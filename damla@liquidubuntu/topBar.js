import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Battery, ClockContent, StatusContent} from './topContent.js';
import {paced, read} from './settings.js';
import {TopDrop} from './topDrop.js';

const DWELL = 420;      // simgenin üstünde bekleme (ms)
const GRACE = 260;      // imleç ayrılınca kapanma payı (ms)
const POLL = 60;
const BUTTONS = Clutter.ModifierType.BUTTON1_MASK | Clutter.ModifierType.BUTTON2_MASK |
    Clutter.ModifierType.BUTTON3_MASK;

/// Üst barda saatin ve durum simgelerinin altından cam damla sarkıtır.
/// Tıklama olduğu gibi Ubuntu'nun kendi menüsünü açar.
export class TopBar {
    constructor(arranger, groups) {
        this._battery = new Battery();
        this._closing = new Set();
        this._buttons = [];
        this._watch(Main.panel.statusArea.dateMenu, () => read('clock-drop') ? new ClockContent() : null);
        this._watch(Main.panel.statusArea.quickSettings, () => new StatusContent(this._battery, arranger, groups));
        Main.overview.connectObject('showing', () => this._close(), this);
    }

    destroy() {
        Main.overview.disconnectObject(this);
        for (const button of this._buttons) {
            button.disconnectObject(this);
            button.menu?.disconnectObject(this);
        }
        this._buttons = [];
        this._cancelDwell();
        this._stopPolling();
        this._drop?.destroy();
        for (const drop of [...this._closing])
            drop.destroy();
        this._battery.destroy();
    }

    get drop() {
        return this._drop ?? null;
    }

    _watch(button, makeContent) {
        if (!button)
            return;
        this._buttons.push(button);
        button.connectObject(
            'notify::hover', () => this._hoverChanged(button, makeContent),
            'destroy', () => {
                this._buttons = this._buttons.filter(b => b !== button);
                this._cancelDwell();
                this._close();
            }, this);
        button.menu?.connectObject('open-state-changed', (_menu, open) => {
            this._cancelDwell();
            this._close();
            // Menü kapanınca imleç hâlâ düğmedeyse damla açılmasın; çıkıp geri gelince açılır
            this._muted = !open && this._isOver(button) ? button : null;
        }, this);
    }

    _isOver(button) {
        const [x, y] = global.get_pointer();
        const [bx, by] = button.get_transformed_position();
        const [w, h] = button.get_transformed_size();
        return x >= bx && x < bx + w && y >= by && y < by + h;
    }

    _hoverChanged(button, makeContent) {
        this._cancelDwell();
        if (!button.hover && !button.menu?.isOpen && !this._isOver(button))
            this._muted = null;
        if (!button.hover || this._muted === button || this._drop?.button === button)
            return;
        this._dwellId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, paced(DWELL), () => {
            this._dwellId = 0;
            this._open(button, makeContent);
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelDwell() {
        if (this._dwellId)
            GLib.source_remove(this._dwellId);
        this._dwellId = 0;
    }

    _open(button, makeContent) {
        // Düğme basılıyken (pencere ya da dosya taşırken) araya girme
        if (Main.overview.visible || Main.actionMode !== Shell.ActionMode.NORMAL ||
            button.menu?.isOpen || global.get_pointer()[2] & BUTTONS)
            return;
        this._close();
        try {
            const content = makeContent();
            if (!content)
                return;
            this._drop = new TopDrop(button, content, drop => this._closed(drop));
        } catch (e) {
            logError(e, 'Damla: üst damla açılamadı');
            this._drop = null;
            return;
        }
        this._outside = 0;
        this._pollId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, POLL, () => this._poll());
    }

    _poll() {
        const [x, y] = global.get_pointer();
        const {busy} = this._drop;
        this._outside = busy || this._drop.contains(x, y) ? 0 : this._outside + POLL;
        if (busy || this._outside < GRACE && Main.actionMode === Shell.ActionMode.NORMAL)
            return GLib.SOURCE_CONTINUE;
        this._pollId = 0;
        this._close();
        return GLib.SOURCE_REMOVE;
    }

    _stopPolling() {
        if (this._pollId)
            GLib.source_remove(this._pollId);
        this._pollId = 0;
    }

    _close() {
        this._stopPolling();
        const drop = this._drop;
        this._drop = null;
        if (!drop)
            return;
        this._closing.add(drop);
        drop.close();
    }

    _closed(drop) {
        this._closing.delete(drop);
        if (this._drop === drop) {
            this._drop = null;
            this._stopPolling();
        }
    }
}
