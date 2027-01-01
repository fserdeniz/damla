import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Switch} from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {isDefault, KEYS, read, resetAll, unwatch, watch, write} from './settings.js';
import {TextIndex} from './shelfText.js';
import {iconButton, label} from './widgets.js';

const ROOM = 190;           // başlık, pay ve üst bar için ekrandan ayrılan yükseklik (px)

/// wide: seçenekler adın altında, satır boyunca. needs: açık olması gereken ayar
const SECTIONS = [
    ['Pencereler', [
        {key: 'big-window', name: 'Düzen değişince', wide: true, choices: [['stay', 'Herkes yerinde kalsın'], ['front', 'Öndeki büyüsün']]},
        {key: 'gap', name: 'Pencere aralığı', choices: [['narrow', 'Dar'], ['normal', 'Normal'], ['wide', 'Geniş']]},
        {key: 'join-windows', name: 'Yaklaştırınca camla birleştir'},
    ]],
    ['Dock', [
        {key: 'window-drops', name: 'Üstüne gelince pencere damlaları'},
        {key: 'folder-drops', name: 'Dosya sürüklerken klasörlere gir'},
    ]],
    ['Üst bar', [
        {key: 'clock-drop', name: 'Saat damlası'},
    ]],
    ['Ekran görüntüleri', [
        {key: 'shelf', name: 'Ekran görüntüsü rafı'},
        {key: 'shelf-peek', name: 'Yeni görüntü kendiliğinden belirsin', needs: 'shelf'},
        {key: 'shelf-text', name: 'Arama için görüntüdeki yazıyı oku', needs: 'shelf', hidden: () => !TextIndex.available},
    ]],
    ['Genel', [
        {key: 'speed', name: 'Açılma hızı', choices: [['fast', 'Hızlı'], ['normal', 'Normal'], ['calm', 'Sakin']]},
    ]],
];

class SwitchRow {
    constructor({key, name}) {
        this._key = key;
        this._switch = new Switch(read(key));
        this.actor = new St.Button({style_class: 'damla-setting', x_expand: true, accessible_name: name});
        const box = new St.BoxLayout({style_class: 'damla-row', x_expand: true});
        box.add_child(label('damla-setting-name', {text: name, x_expand: true}));
        this._switch.y_align = Clutter.ActorAlign.CENTER;
        box.add_child(this._switch);
        this.actor.set_child(box);
        this.actor.connect('clicked', () => write(key, !read(key)));
    }

    sync(usable) {
        this._switch.state = read(this._key);
        this.actor.reactive = usable;
        this.actor.opacity = usable ? 255 : 100;
    }
}

class ChoiceRow {
    constructor({key, name, choices, wide = false}) {
        this._key = key;
        this.actor = new St.BoxLayout({
            style_class: `damla-setting damla-choice-row${wide ? ' wide' : ''}`, vertical: wide, x_expand: true,
        });
        this.actor.add_child(label('damla-setting-name', {text: name, x_expand: true, x_align: Clutter.ActorAlign.START}));
        const box = new St.BoxLayout({style_class: 'damla-choices', x_expand: wide, y_align: Clutter.ActorAlign.CENTER});
        box.layout_manager.homogeneous = wide;
        this.buttons = new Map();
        for (const [value, text] of choices) {
            const button = new St.Button({style_class: 'damla-choice', label: text, x_expand: wide, accessible_name: `${name}: ${text}`});
            button.connect('clicked', () => write(key, value));
            box.add_child(button);
            this.buttons.set(value, button);
        }
        this.actor.add_child(box);
    }

    sync() {
        const now = read(this._key);
        for (const [value, button] of this.buttons) {
            if (value === now)
                button.add_style_pseudo_class('checked');
            else
                button.remove_style_pseudo_class('checked');
        }
    }
}

/// Durum damlasının içinde açılan ayarlar. Her değişiklik hemen geçerli olur.
export class SettingsPage {
    /// host: {back()}
    constructor(_item, host) {
        this.title = 'Damla ayarları';
        this.busy = false;
        this.rows = new Map();
        this._needs = new Map();
        this.actor = new St.BoxLayout({style_class: 'damla-stack', vertical: true});

        const head = new St.BoxLayout({style_class: 'damla-row'});
        this._back = iconButton('go-previous-symbolic', () => host.back());
        head.add_child(this._back);
        head.add_child(label('damla-heading', {x_expand: true, text: this.title}));
        this.reset = new St.Button({style_class: 'damla-reset', label: 'Varsayılanlar', y_align: Clutter.ActorAlign.CENTER});
        this.reset.connect('clicked', () => resetAll());
        head.add_child(this.reset);
        this.actor.add_child(head);

        const list = new St.BoxLayout({vertical: true, x_expand: true});
        for (const [title, items] of SECTIONS) {
            list.add_child(label('damla-section', {text: title}));
            for (const item of items.filter(i => !i.hidden?.())) {
                const row = item.choices ? new ChoiceRow(item) : new SwitchRow(item);
                this.rows.set(item.key, row);
                this._needs.set(item.key, item.needs);
                list.add_child(row.actor);
            }
        }
        const {height} = Main.layoutManager.primaryMonitor ?? {height: 1080};
        this.scroll = new St.ScrollView({
            hscrollbar_policy: St.PolicyType.NEVER, overlay_scrollbars: true, x_expand: true,
            style: `max-height: ${Math.max(200, height - ROOM)}px;`,
        });
        this.scroll.add_child(list);
        this.actor.add_child(this.scroll);

        for (const key of KEYS)
            watch(key, () => this._sync(), this);
        this._sync();
    }

    leave() {
        unwatch(this);
    }

    _sync() {
        for (const [key, row] of this.rows) {
            const needs = this._needs.get(key);
            row.sync(!needs || read(needs));
        }
        const changed = !isDefault();
        this.reset.reactive = changed;
        this.reset.opacity = changed ? 255 : 0;
    }
}
