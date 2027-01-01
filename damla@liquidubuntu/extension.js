import GLib from 'gi://GLib';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {Arranger} from './arranger.js';
import {Bonds} from './bonds.js';
import {DragGuide} from './dragGuide.js';
import {Drops} from './drops.js';
import {Folders} from './folders.js';
import {Groups} from './groups.js';
import {Helper} from './helper.js';
import {setLanguage, t} from './i18n.js';
import {NameCard} from './nameForm.js';
import {closeSettings, openSettings, paced, read, unwatch, watch} from './settings.js';
import {Shelf} from './shelf.js';
import {TitleDrag} from './titleDrag.js';
import {TopBar} from './topBar.js';

const DOCKS = ['ubuntu-dock@ubuntu.com', 'dash-to-dock@micxgx.gmail.com'];
const DWELL = 380;          // ikonun üstünde bekleme (ms)
const SWITCH_DWELL = 140;   // damlalar açıkken başka ikona geçiş (ms)
const GRACE = 240;          // imleç ayrılınca kapanma payı (ms)
const POLL = 60;
const MAX_WINDOWS = 12;

export default class DamlaExtension extends Extension {
    enable() {
        const self = this;
        openSettings(this);
        // Öteki izleyenlerden önce bağlanır: onlar çalışırken dil değişmiş olur
        watch('language', () => setLanguage(read('language')), this);
        setLanguage(read('language'));
        this._icons = new Map();
        this._docks = new Map();
        this._closingDrops = new Set();
        this._extensionsId = Main.extensionManager.connect('extension-state-changed',
            () => this._findDocks());
        this._overviewId = Main.overview.connect('showing', () => this._close());
        this._workspaceId = global.workspace_manager.connect('active-workspace-changed',
            () => this._close());
        this._helper = new Helper(this.path);
        this._folders = new Folders(this._helper, () => [...this._docks.keys()]);
        this._guide = new DragGuide({
            folders: this._folders,
            docks: () => [...this._docks.keys()],
            icons: () => [...this._icons].map(([icon, {dock}]) => [icon, dock]),
            openFor: (icon, dock) => this._open(icon, dock, true),
            closeDrops: () => this._close(),
            get drops() {
                return self._drops;
            },
        });
        // Bonds'tan önce bağlanır: taşıma bitince pencere yerine konmuş olur
        this._titleDrag = new TitleDrag();
        this._bonds = new Bonds({
            isAway: window => this._guide?.isAway(window) ?? false,
            arrange: (kind, windows) => this._arranger.arrange(kind, windows),
            save: (windows, at) => this._askGroup(windows, at),
        });
        this._arranger = new Arranger(this._bonds);
        this._groups = new Groups(this._bonds, this._arranger);
        this._topBar = new TopBar(this._arranger, this._groups);
        watch('shelf', () => this._syncShelf(), this);
        this._syncShelf();
        this._findDocks();
    }

    disable() {
        unwatch(this);
        this._shelf?.destroy();
        this._shelf = null;
        this._titleDrag.destroy();
        this._titleDrag = null;
        this._topBar.destroy();
        this._topBar = null;
        this._card?.close(false);
        this._groups.destroy();
        this._groups = null;
        this._arranger.destroy();
        this._arranger = null;
        this._bonds.destroy();
        this._bonds = null;
        this._guide.destroy();
        this._guide = null;
        this._folders.destroy();
        this._folders = null;
        this._helper.destroy();
        this._helper = null;
        Main.extensionManager.disconnect(this._extensionsId);
        Main.overview.disconnect(this._overviewId);
        global.workspace_manager.disconnect(this._workspaceId);
        this._cancelDwell();
        this._stopPolling();
        this._releaseDock();
        this._drops?.destroy();
        for (const drops of [...this._closingDrops])
            drops.destroy();
        this._forgetDocks();
        if (this._manager)
            this._manager.disconnect(this._managerId);
        this._manager = null;
        this._drops = null;
        this._icons = this._docks = this._closingDrops = null;
        closeSettings();
    }

    /// Camdaki yer iminden: grubun adı pencerelerin olduğu yerde sorulur.
    _askGroup(all, at) {
        const groups = this._groups, windows = groups.savable(all);
        if (windows.length < 2)
            return;
        this._card?.close(false);
        this._card = new NameCard(at, {
            title: t('Grubu kaydet'), name: groups.suggest(windows),
            icons: windows.map(w => Shell.WindowTracker.get_default().get_window_app(w).get_icon()),
            verb: name => groups.find(name) ? t('Güncelle') : t('Kaydet'),
            submit: name => groups.save(name, windows.filter(w => w.get_compositor_private())),
            closed: () => (this._card = null),
        });
    }

    _syncShelf() {
        if (read('shelf') === !!this._shelf)
            return;
        this._shelf?.destroy();
        this._shelf = read('shelf') ? new Shelf(this._helper) : null;
    }

    /// Dock eklentisinin modülünden yöneticisine ulaşır (modül önbellekten gelir).
    async _findDocks() {
        const dock = DOCKS.map(uuid => Main.extensionManager.lookup(uuid))
            .find(e => e?.stateObj && e.enabled);
        if (!dock)
            return;
        let manager = null;
        try {
            ({dockManager: manager} = await import(dock.dir.get_child('extension.js').get_uri()));
        } catch (e) {
            logError(e, 'Damla: dock bulunamadı');
        }
        if (!manager || !this._docks || manager === this._manager)
            return;
        this._manager = manager;
        this._managerId = manager.connect('docks-ready', () => this._watchDocks());
        this._watchDocks();
    }

    _watchDocks() {
        this._forgetDocks();
        for (const dock of this._manager._allDocks) {
            const box = dock.dash._box;
            const scan = () => {
                for (const icon of dock.dash.getAppIcons())
                    this._watchIcon(icon, dock);
            };
            const addedId = box.connect('child-added', () => {
                // İkon, kapsayıcısına bu sinyalden sonra yerleşebilir
                GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                    if (this._docks?.has(dock))
                        scan();
                    return GLib.SOURCE_REMOVE;
                });
            });
            const destroyId = dock.connect('destroy', () => {
                this._docks?.delete(dock);
                if (this._drops)
                    this._drops.destroy();
            });
            this._docks.set(dock, {box, addedId, destroyId});
            scan();
        }
    }

    _forgetDocks() {
        for (const [dock, {box, addedId, destroyId}] of this._docks) {
            box.disconnect(addedId);
            dock.disconnect(destroyId);
        }
        this._docks.clear();
        for (const [icon, {ids}] of this._icons)
            ids.forEach(id => icon.disconnect(id));
        this._icons.clear();
    }

    _watchIcon(icon, dock) {
        if (this._icons.has(icon) || !icon.app)
            return;
        this._icons.set(icon, {dock, ids: [
            icon.connect('notify::hover', () => this._hoverChanged(icon, dock)),
            icon.connect('button-press-event', () => {
                this._cancelDwell();
                this._close();
                return false;
            }),
            icon.connect('destroy', () => {
                this._icons?.delete(icon);
                if (this._dwellIcon === icon)
                    this._cancelDwell();
                if (this._drops?.icon === icon)
                    this._drops.destroy();
            }),
        ]});
    }

    _windows(app) {
        const windows = app.get_windows().filter(w => !w.skip_taskbar && w.get_compositor_private());
        return windows.slice(0, MAX_WINDOWS);
    }

    _hoverChanged(icon, dock) {
        if (!icon.hover) {
            if (this._dwellIcon === icon)
                this._cancelDwell();
            return;
        }
        if (this._drops?.icon === icon && !this._drops.closing)
            return;
        // Sürüklerken damlaları DragGuide açar
        if (this._guide?.busy || !read('window-drops'))
            return;
        this._cancelDwell();
        this._dwellIcon = icon;
        this._dwellId = GLib.timeout_add(GLib.PRIORITY_DEFAULT,
            paced(this._drops ? SWITCH_DWELL : DWELL), () => {
                this._dwellId = 0;
                this._dwellIcon = null;
                this._open(icon, dock);
                return GLib.SOURCE_REMOVE;
            });
    }

    _cancelDwell() {
        if (this._dwellId)
            GLib.source_remove(this._dwellId);
        this._dwellId = 0;
        this._dwellIcon = null;
    }

    /// dragging: dock'u DragGuide açık tutar
    _open(icon, dock, dragging = false) {
        if (Main.overview.visible || Main.actionMode !== Shell.ActionMode.NORMAL)
            return;
        // Şimdilik yalnızca altta duran dock
        if (!dock.isHorizontal || icon.get_transformed_position()[1] < global.stage.height / 2)
            return;
        const windows = this._windows(icon.app);
        this._close();
        if (!windows.length)
            return;

        try {
            this._drops = new Drops(icon, windows, dock, drops => this._closed(drops));
        } catch (e) {
            logError(e, 'Damla: açılamadı');
            this._drops = null;
            return;
        }
        // Dock, damlalar açıkken gizlenmesin ve ad etiketini kapatsın
        if (!dragging) {
            this._heldIcon = icon;
            icon.emit('menu-state-changed', true);
        }
        this._outside = 0;
        this._pollId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, POLL, () => this._poll());
    }

    _poll() {
        const [x, y] = global.get_pointer();
        if (Main.actionMode !== Shell.ActionMode.NORMAL) {
            this._pollId = 0;
            this._close();
            return GLib.SOURCE_REMOVE;
        }
        this._outside = this._drops.contains(x, y) ? 0 : this._outside + POLL;
        if (this._outside < GRACE)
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

    _releaseDock() {
        const icon = this._heldIcon;
        this._heldIcon = null;
        // Sağ tık menüsü açıldıysa dock'u o tutuyor
        if (icon && this._icons.has(icon) && !icon._menu?.isOpen)
            icon.emit('menu-state-changed', false);
    }

    _close() {
        this._stopPolling();
        const drops = this._drops;
        this._drops = null;
        if (!drops)
            return;
        this._releaseDock();
        this._closingDrops.add(drops);
        drops.close();
    }

    _closed(drops) {
        this._closingDrops?.delete(drops);
        if (this._drops === drops) {
            this._drops = null;
            this._stopPolling();
            this._releaseDock();
        }
    }
}
