import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {QuickMenuToggle, QuickToggle} from 'resource:///org/gnome/shell/ui/quickSettings.js';

import {BluetoothPage, PowerPage} from './devicePages.js';
import {t} from './i18n.js';
import {WifiPage} from './wifiPage.js';
import {press, shellName} from './widgets.js';

const COLUMNS = 2;
const SPACING = 8;

const label = style_class => {
    const l = new St.Label({style_class, x_align: Clutter.ActorAlign.START});
    l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return l;
};

/// Kabuğun hızlı ayarlar menüsü; yoksa null
const quickSettings = () => Main.panel.statusArea.quickSettings ?? null;

/// Öğenin listesi damlanın içinde açılabiliyorsa onun sayfası; yoksa null
function pageFor(item) {
    const qs = quickSettings();
    if (item === qs._network?._wirelessToggle)
        return WifiPage;
    if (item === qs._bluetooth?.quickSettingsItems[0] && item._client)
        return BluetoothPage;
    if (item === qs._powerProfiles?.quickSettingsItems[0] && item._proxy && item._profileItems)
        return PowerPage;
    return null;
}

/// Hızlı ayarlar menüsünü, verilen öğenin alt menüsü açık olarak gösterir.
function openMenu(item) {
    quickSettings().menu.open();
    item.menu.open();
}

/// Ubuntu'nun hızlı ayar düğmelerinden birinin damladaki karşılığı.
class Tile {
    /// onIcon verilirse yuvarlak simge ayrı bir düğme olur
    constructor(width, onIcon = null) {
        this.actor = new St.BoxLayout({style_class: 'damla-tile', width, reactive: true, track_hover: true});
        this.button = new St.Button({x_expand: true, style_class: 'damla-tile-main'});
        const box = new St.BoxLayout({x_expand: true});
        this._icon = new St.Icon({icon_size: 16});
        this._badge = new (onIcon ? St.Button : St.Bin)({
            style_class: 'damla-tile-icon', child: this._icon, y_align: Clutter.ActorAlign.CENTER,
        });
        this.icon = this._badge;
        if (onIcon)
            this._badge.connect('clicked', onIcon);
        const texts = new St.BoxLayout({
            vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER,
        });
        this._title = label('damla-tile-title');
        this._subtitle = label('damla-tile-subtitle');
        texts.add_child(this._title);
        texts.add_child(this._subtitle);
        box.add_child(this._badge);
        box.add_child(texts);
        this.button.set_child(box);
        this.actor.add_child(this.button);
    }

    set({title, subtitle, gicon, checked, reactive = true}) {
        this._title.text = shellName(title);
        this._subtitle.text = shellName(subtitle);
        this._subtitle.visible = this._subtitle.text !== '';
        this._icon.gicon = gicon;
        this.checked = checked;
        this.button.reactive = reactive;
        this.actor.opacity = reactive ? 255 : 110;
        if (checked)
            this._badge.add_style_pseudo_class('checked');
        else
            this._badge.remove_style_pseudo_class('checked');
    }
}

/// Hızlı ayar kutucukları. host: {close(), resized(), openPage(Page, item)}
export class Tiles {
    constructor(width, host) {
        this._width = Math.floor((width - SPACING * (COLUMNS - 1)) / COLUMNS);
        this._host = host;
        this._layout = new Clutter.GridLayout({column_spacing: SPACING, row_spacing: SPACING});
        this.actor = new St.Widget({layout_manager: this._layout});
        this._entries = [];
        this._syncs = [];

        const qs = quickSettings();
        const skipped = qs?._backgroundApps?.quickSettingsItems ?? [];
        for (const item of qs?.menu._grid?.get_children() ?? []) {
            if ((item instanceof QuickToggle || item instanceof QuickMenuToggle) && !skipped.includes(item))
                this._mirror(item);
        }
        this._addDoNotDisturb();
        this._place();
        this.actor.connect('destroy', () => {
            // Gizli kutucuklar ızgarada değildir
            for (const {tile} of this._entries) {
                if (!tile.actor.get_parent())
                    tile.actor.destroy();
            }
        });
    }

    get tiles() {
        return this._entries.filter(e => e.visible()).map(e => e.tile);
    }

    translate() {
        this._syncs.forEach(sync => sync());
    }

    _mirror(item) {
        // Listesi damlanın içinde açılanlarda aç/kapat yalnızca yuvarlak simgededir
        const Page = pageFor(item);
        const tile = new Tile(this._width, Page ? () => press(item) : null);
        const hasMenu = item instanceof QuickMenuToggle;
        let arrow = null;
        if (hasMenu) {
            arrow = new St.Button({
                style_class: 'damla-tile-arrow', y_align: Clutter.ActorAlign.CENTER,
                child: new St.Icon({icon_name: 'go-next-symbolic', icon_size: 14}),
            });
            arrow.connect('clicked', () => {
                if (Page) {
                    this._host.openPage(Page, item);
                    return;
                }
                this._host.close();
                openMenu(item);
            });
            tile.actor.add_child(arrow);
            tile.arrow = arrow;
        }
        const sync = () => {
            tile.set({
                title: item.title, subtitle: item.subtitle, checked: item.checked, reactive: item.reactive,
                gicon: item.gicon ?? new Gio.ThemedIcon({name: item.icon_name ?? 'image-missing-symbolic'}),
            });
            if (arrow)
                arrow.visible = item.menu_enabled && item.reactive;
        };
        for (const name of ['title', 'subtitle', 'checked', 'reactive', 'gicon', 'icon-name'])
            item.connectObject(`notify::${name}`, sync, tile.actor);
        if (hasMenu)
            item.connectObject('notify::menu-enabled', sync, tile.actor);
        item.connectObject('notify::visible', () => this._place(), tile.actor);
        tile.button.connect('clicked', () => {
            // Seçenek yoksa (menu_enabled kapalı) kutucuğun tamamı aç/kapat düğmesidir
            if (Page && item.menu_enabled)
                this._host.openPage(Page, item);
            else
                press(item);
        });
        tile.item = item;
        sync();
        this._syncs.push(sync);
        this._entries.push({tile, visible: () => item.visible});
    }

    /// GNOME 46'da bu düğme takvim menüsündedir
    _addDoNotDisturb() {
        const tile = new Tile(this._width);
        const settings = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        const sync = () => {
            const on = !settings.get_boolean('show-banners');
            tile.set({
                title: t('Rahatsız Etme'), subtitle: null, checked: on,
                gicon: new Gio.ThemedIcon({
                    name: on ? 'notifications-disabled-symbolic' : 'preferences-system-notifications-symbolic',
                }),
            });
        };
        settings.connectObject('changed::show-banners', sync, tile.actor);
        tile.button.connect('clicked', () =>
            settings.set_boolean('show-banners', !settings.get_boolean('show-banners')));
        tile.id = 'dnd';
        sync();
        this._syncs.push(sync);
        this._entries.push({tile, visible: () => true});
    }

    _place() {
        this.actor.remove_all_children();
        this.tiles.forEach((tile, i) =>
            this._layout.attach(tile.actor, i % COLUMNS, Math.floor(i / COLUMNS), 1, 1));
        this._host.resized();
    }
}

/// Ekran görüntüsü, ayarlar, kilit ve kapatma düğmeleri.
export function systemButtons(close, makeButton) {
    const row = new St.BoxLayout({
        style_class: 'damla-system', x_align: Clutter.ActorAlign.CENTER,
    });
    const items = quickSettings()?._system?._systemItem?.child?.get_children() ?? [];
    for (const item of items) {
        if (item instanceof QuickToggle || !(item instanceof St.Button) || !item.visible)
            continue;
        const name = item.icon_name ?? item.child?.icon_name;
        const gicon = item.child?.gicon ?? (name ? new Gio.ThemedIcon({name}) : null);
        if (!gicon)
            continue;
        const button = makeButton(null, () => {
            close();
            if (item.menu)
                openMenu(item);
            else
                press(item);
        });
        button.child.gicon = gicon;
        button.accessible_name = item.accessible_name;
        button.item = item;
        row.add_child(button);
    }
    return row;
}

/// Parlaklık ve mikrofon gibi kaydırıcılar: kabuğun kendi kaydırıcısına iki yönlü bağlıdır.
export const shellSliders = () => {
    const qs = quickSettings();
    return [qs?._brightness, qs?._volumeInput].map(i => i?.quickSettingsItems?.[0]).filter(i => i?.slider);
};
