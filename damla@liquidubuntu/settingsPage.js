import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Switch} from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {LANGUAGES, mark, t} from './i18n.js';
import {isDefault, KEYS, read, resetAll, unwatch, watch, write} from './settings.js';
import {TextIndex} from './shelfText.js';
import {iconButton, label} from './widgets.js';

const ROOM = 190;           // başlık, pay ve üst bar için ekrandan ayrılan yükseklik (px)

/// wide: seçenekler adın altında, satır boyunca. needs: açık olması gereken ayar
const SECTIONS = [
    [mark('Pencereler'), [
        {key: 'big-window', name: mark('Düzen değişince'), wide: true, choices: [['stay', mark('Herkes yerinde kalsın')], ['front', mark('Öndeki büyüsün')]]},
        {key: 'gap', name: mark('Pencere aralığı'), choices: [['narrow', mark('Dar')], ['normal', mark('Normal')], ['wide', mark('Geniş')]]},
        {key: 'join-windows', name: mark('Yaklaştırınca camla birleştir')},
        {key: 'title-drag', name: mark('Başlığın her yerinden taşı')},
    ]],
    [mark('Dock'), [
        {key: 'window-drops', name: mark('Üstüne gelince pencere damlaları')},
        {key: 'folder-drops', name: mark('Dosya sürüklerken klasörlere gir')},
    ]],
    [mark('Üst bar'), [
        {key: 'clock-drop', name: mark('Saat damlası')},
    ]],
    [mark('Ekran görüntüleri'), [
        {key: 'shelf', name: mark('Ekran görüntüsü rafı')},
        {key: 'shelf-peek', name: mark('Yeni görüntü kendiliğinden belirsin'), needs: 'shelf'},
        {key: 'shelf-text', name: mark('Arama için görüntüdeki yazıyı oku'), needs: 'shelf', hidden: () => !TextIndex.available},
    ]],
    [mark('Genel'), [
        {key: 'speed', name: mark('Açılma hızı'), choices: [['fast', mark('Hızlı')], ['normal', mark('Normal')], ['calm', mark('Sakin')]]},
        {key: 'language', name: mark('Dil'), choices: [
            ['auto', mark('Otomatik')], ...Object.entries(LANGUAGES).map(([code, {name}]) => [code, name]),
        ]},
    ]],
];

class SwitchRow {
    constructor({key, name}) {
        this._key = key;
        this._name = name;
        this._switch = new Switch(read(key));
        this.actor = new St.Button({style_class: 'damla-setting', x_expand: true});
        const box = new St.BoxLayout({style_class: 'damla-row', x_expand: true});
        this._label = label('damla-setting-name', {x_expand: true});
        box.add_child(this._label);
        this._switch.y_align = Clutter.ActorAlign.CENTER;
        box.add_child(this._switch);
        this.actor.set_child(box);
        this.actor.connect('clicked', () => write(key, !read(key)));
    }

    sync(usable) {
        this._label.text = this.actor.accessible_name = t(this._name);
        this._switch.state = read(this._key);
        this.actor.reactive = usable;
        this.actor.opacity = usable ? 255 : 100;
    }
}

class ChoiceRow {
    constructor({key, name, choices, wide = false}) {
        this._key = key;
        this._name = name;
        this.actor = new St.BoxLayout({
            style_class: `damla-setting damla-choice-row${wide ? ' wide' : ''}`, vertical: wide, x_expand: true,
        });
        this._label = label('damla-setting-name', {x_expand: true, x_align: Clutter.ActorAlign.START});
        this.actor.add_child(this._label);
        const box = new St.BoxLayout({style_class: 'damla-choices', x_expand: wide, y_align: Clutter.ActorAlign.CENTER});
        box.layout_manager.homogeneous = wide;
        this.buttons = new Map();
        for (const [value, text] of choices) {
            const button = new St.Button({style_class: 'damla-choice', x_expand: wide});
            button.text = text;
            button.connect('clicked', () => write(key, value));
            box.add_child(button);
            this.buttons.set(value, button);
        }
        this.actor.add_child(box);
    }

    sync() {
        const now = read(this._key);
        this._label.text = t(this._name);
        for (const [value, button] of this.buttons) {
            button.label = t(button.text);
            button.accessible_name = `${t(this._name)}: ${button.label}`;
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
        this.busy = false;
        this.rows = new Map();
        this._needs = new Map();
        this._sections = [];
        this.actor = new St.BoxLayout({style_class: 'damla-stack', vertical: true});

        const head = new St.BoxLayout({style_class: 'damla-row'});
        this._back = iconButton('go-previous-symbolic', () => host.back());
        head.add_child(this._back);
        this._heading = label('damla-heading', {x_expand: true});
        head.add_child(this._heading);
        this.reset = new St.Button({style_class: 'damla-reset', y_align: Clutter.ActorAlign.CENTER});
        this.reset.connect('clicked', () => resetAll());
        head.add_child(this.reset);
        this.actor.add_child(head);

        const list = new St.BoxLayout({vertical: true, x_expand: true});
        for (const [title, items] of SECTIONS) {
            const section = label('damla-section');
            this._sections.push([section, title]);
            list.add_child(section);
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

        for (const key of [...KEYS, 'language'])
            watch(key, () => this._sync(), this);
        this._sync();
    }

    get title() {
        return t('Damla ayarları');
    }

    leave() {
        unwatch(this);
    }

    _sync() {
        this._heading.text = this.title;
        this.reset.label = t('Varsayılanlar');
        for (const [section, title] of this._sections)
            section.text = t(title);
        for (const [key, row] of this.rows) {
            const needs = this._needs.get(key);
            row.sync(!needs || read(needs));
        }
        const changed = !isDefault();
        this.reset.reactive = changed;
        this.reset.opacity = changed ? 255 : 0;
    }
}
