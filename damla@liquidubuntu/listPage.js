import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {Switch} from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {iconButton, label, press} from './widgets.js';

const ROW = 42;             // satır yüksekliği (px)
const VISIBLE_ROWS = 7;     // kaydırmadan görünen satır
const REFRESH = 1000;       // ms

class Row {
    constructor(key, onClick) {
        this.key = key;
        this.actor = new St.Button({style_class: 'damla-network', height: ROW, x_expand: true});
        const box = new St.BoxLayout({style_class: 'damla-row', x_expand: true});
        this._icon = new St.Icon({style_class: 'damla-network-icon', icon_size: 16, y_align: Clutter.ActorAlign.CENTER});
        this._name = label('damla-network-name', {x_expand: true});
        this._status = label('damla-tile-subtitle');
        this._lock = new St.Icon({
            icon_name: 'network-wireless-encrypted-symbolic', icon_size: 12,
            y_align: Clutter.ActorAlign.CENTER,
        });
        for (const child of [this._icon, this._name, this._status, this._lock])
            box.add_child(child);
        this.actor.set_child(box);
        this.actor.connect('clicked', () => onClick(key));
        this.actor.connect('notify::hover', () => this._syncStatus());
    }

    /// action: imleç üstündeyken durumun yerine yazılan, tıklamanın ne yapacağı
    set({icon, name, status = '', action = null, locked = false, checked = false}) {
        this._icon.icon_name = icon;
        this._name.text = name;
        this._text = {status, action};
        this._lock.visible = locked;
        if (checked)
            this.actor.add_style_pseudo_class('checked');
        else
            this.actor.remove_style_pseudo_class('checked');
        this._syncStatus();
    }

    _syncStatus() {
        const {status, action} = this._text ?? {};
        this._status.text = (this.actor.hover && action) || status || '';
    }
}

/// Damlanın içinde, ana sayfanın yerine açılan liste. Alt sınıflar şunları verir:
/// title, on, items(), select(key), emptyText
export class ListPage {
    /// host: {root, back(), close(), resized()}
    constructor(toggle, host) {
        this._toggle = toggle;
        this._host = host;
        this._rows = new Map();
        this.actor = new St.BoxLayout({style_class: 'damla-stack', vertical: true});
        this._buildHeader();
        this._buildList();
    }

    /// Alt sınıfın kurucusu bitince çağrılır.
    _start() {
        this._toggle.connectObject('notify::checked', () => this._refresh(), this.actor);
        this._refreshId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, REFRESH, () => {
            this._refresh();
            return GLib.SOURCE_CONTINUE;
        });
        this._refresh();
    }

    /// true iken imleç uzaklaşsa da damla kapanmaz
    get busy() {
        return false;
    }

    /// Damla kapanırken ya da ana sayfaya dönerken; birden çok çağrılabilir.
    leave() {
        if (this._left)
            return;
        this._left = true;
        GLib.source_remove(this._refreshId);
        this._toggle.disconnectObject(this.actor);
        this._onLeave();
    }

    _onLeave() {}

    _goBack() {
        this._host.back();
    }

    _buildHeader() {
        const row = new St.BoxLayout({style_class: 'damla-row'});
        this._back = iconButton('go-previous-symbolic', () => this._goBack());
        this._heading = label('damla-heading', {x_expand: true, text: this.title});
        this._switch = new Switch(false);
        this.power = new St.Button({
            child: this._switch, y_align: Clutter.ActorAlign.CENTER, accessible_name: this.title,
        });
        this.power.connect('clicked', () => press(this._toggle));
        for (const child of [this._back, this._heading, this.power])
            row.add_child(child);
        this.actor.add_child(row);
    }

    _buildList() {
        this._list = new St.BoxLayout({vertical: true, x_expand: true});
        this._scroll = new St.ScrollView({
            hscrollbar_policy: St.PolicyType.NEVER, overlay_scrollbars: true, x_expand: true,
            reactive: true, track_hover: true,
        });
        this._scroll.add_child(this._list);
        this._message = label('damla-message', {x_align: Clutter.ActorAlign.CENTER});
        this.actor.add_child(this._scroll);
        this.actor.add_child(this._message);
    }

    get rows() {
        return this._list.get_children().map(a => [...this._rows.values()].find(r => r.actor === a));
    }

    _refresh() {
        if (this._left)
            return;
        const items = this.on ? this.items() : [];
        const keys = items.map(i => i.key);
        for (const [key, row] of this._rows) {
            if (!keys.includes(key)) {
                row.actor.destroy();
                this._rows.delete(key);
            }
        }
        for (const item of items) {
            if (!this._rows.has(item.key)) {
                const row = new Row(item.key, key => this.select(key));
                this._rows.set(item.key, row);
                this._list.add_child(row.actor);
            }
            this._rows.get(item.key).set(item);
        }
        // İmleç listedeyken satırların yeri değişmesin; yanlış satıra tıklanır
        if (!this._scroll.hover)
            keys.forEach((key, i) => this._list.set_child_at_index(this._rows.get(key).actor, i));

        this._switch.state = this.on;
        this.power.reactive = this._toggle.reactive;
        this._message.text = this.emptyText;
        this._syncView();
    }

    _syncView() {
        const shown = Math.min(this._rows.size, VISIBLE_ROWS);
        this._scroll.visible = shown > 0;
        this._message.visible = shown === 0;
        this._scroll.height = ROW * shown;
        this._resizeIf(`${shown}`);
    }

    /// Yalnızca biçim değiştiyse damlayı yeniden boyutlandırır.
    _resizeIf(shape) {
        if (shape === this._shape)
            return;
        this._shape = shape;
        this._host.resized();
    }
}
