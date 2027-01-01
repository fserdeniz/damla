import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';
import UPower from 'gi://UPowerGlib';

import {loadInterfaceXML} from 'resource:///org/gnome/shell/misc/fileUtils.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Slider} from 'resource:///org/gnome/shell/ui/slider.js';
import {getMixerControl} from 'resource:///org/gnome/shell/ui/status/volume.js';

import {GroupRow} from './groupsPage.js';
import {t} from './i18n.js';
import {shellSliders, systemButtons, Tiles} from './quickTiles.js';
import {clamp01} from './drops.js';
import {Spring} from './spring.js';
import {LayoutRow} from './layoutRow.js';
import {unwatch, watch} from './settings.js';
import {SettingsPage} from './settingsPage.js';
import {iconButton, label} from './widgets.js';

const STATUS_WIDTH = 380;
const PADDING = 18;         // .damla-panel ile aynı
const SHIFT = 100;          // sayfa geçişi yayının yolu

const DeviceProxy = Gio.DBusProxy.makeProxyWrapper(
    loadInterfaceXML('org.freedesktop.UPower.Device'));

const duration = seconds => {
    const minutes = Math.round(seconds / 60);
    const h = Math.floor(minutes / 60), m = minutes % 60;
    return [h && t('{} sa', h), (m || !h) && t('{} dk', m)].filter(Boolean).join(' ');
};

/// Ekran pilinin durumu; damlalar açılıp kapanırken bağlantı açık kalır.
export class Battery {
    constructor() {
        this.onChanged = null;
        this._cancellable = new Gio.Cancellable();
        this._proxy = new DeviceProxy(Gio.DBus.system, 'org.freedesktop.UPower',
            '/org/freedesktop/UPower/devices/DisplayDevice', (_proxy, error) => {
                if (error)
                    return;
                this._proxy.connectObject('g-properties-changed', () => this.onChanged?.(), this);
                this.onChanged?.();
            }, this._cancellable);
    }

    destroy() {
        this.onChanged = null;
        this._cancellable.cancel();
        this._proxy.disconnectObject(this);
    }

    get state() {
        const {IsPresent, Percentage, State, TimeToEmpty, TimeToFull} = this._proxy;
        if (!IsPresent)
            return null;
        const percent = Math.round(Percentage);
        const {CHARGING, DISCHARGING, FULLY_CHARGED} = UPower.DeviceState;
        const charging = State === CHARGING;
        const time = charging ? TimeToFull : State === DISCHARGING ? TimeToEmpty : 0;
        let text = t('Prize takılı');
        if (State === FULLY_CHARGED)
            text = t('Tam dolu');
        else if (charging)
            text = time > 0 ? t('{} sonra dolu', duration(time)) : t('Şarj oluyor');
        else if (State === DISCHARGING)
            text = time > 0 ? t('{} kaldı', duration(time)) : t('Pilde');
        const level = 10 * Math.floor(percent / 10);
        return {
            percent, text, charging,
            low: State === DISCHARGING && percent <= 20,
            icon: `battery-level-${level}${charging ? '-charging' : ''}-symbolic`,
        };
    }
}

/// Görünümleri üst üste dizer; boyu yalnızca `current` belirler. Böylece geçişte
/// çıkan sayfa görünmeyi sürdürür ama damlanın hedef boyunu etkilemez.
const ViewLayout = GObject.registerClass(
class DamlaViewLayout extends Clutter.LayoutManager {
    show(view) {
        this.current = view;
        this.layout_changed();
    }

    vfunc_get_preferred_width(_container, forHeight) {
        return this.current?.get_preferred_width(forHeight) ?? [0, 0];
    }

    vfunc_get_preferred_height(_container, forWidth) {
        return this.current?.get_preferred_height(forWidth) ?? [0, 0];
    }

    vfunc_allocate(container, box) {
        const width = box.get_width();
        for (const child of container.get_children()) {
            if (!child.visible)
                continue;
            const [, height] = child.get_preferred_height(width);
            child.allocate(new Clutter.ActorBox({x1: 0, y1: 0, x2: width, y2: height}));
        }
    }
});

class Content {
    constructor(width) {
        this.onResize = null;
        this.onClose = null;
        this.busy = false;
        this.moving = false;        // içerideki sayfa geçişi sürüyor mu
        this.actor = new St.BoxLayout({style_class: 'damla-panel', vertical: true, width});
    }

    /// Damlanın her karesinde
    step(_dt) {}

    /// Geçişi bitir
    settle() {}

    leave() {}
}

/// Saat, tarih ve çalan parça.
export class ClockContent extends Content {
    constructor() {
        super(400);
        this._time = label('damla-time', {x_align: Clutter.ActorAlign.CENTER});
        this._date = label('damla-date', {x_align: Clutter.ActorAlign.CENTER});
        const head = new St.BoxLayout({vertical: true});
        head.add_child(this._time);
        head.add_child(this._date);
        this.actor.add_child(head);

        this._settings = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        const {_clock: clock, _messageList: list} = Main.panel.statusArea.dateMenu;
        clock?.connectObject('notify::clock', () => this._syncTime(), this.actor);
        this._syncTime();

        // Kabuğun takvim menüsü için zaten izlediği oynatıcılar
        const players = [...list?._mediaSection?._players?.values() ?? []]
            .filter(p => p._visible);
        this._player = players.find(p => p.status === 'Playing') ?? players[0];
        if (this._player)
            this._buildMedia();
    }

    _syncTime() {
        const now = GLib.DateTime.new_now_local();
        const h24 = this._settings.get_string('clock-format') === '24h';
        this._time.text = now.format(h24 ? '%H:%M' : '%-I:%M %p');
        this._date.text = now.format(t('%-d %B %A'));
    }

    _buildMedia() {
        const player = this._player;
        const row = new St.BoxLayout({style_class: 'damla-media'});
        this._cover = new St.Icon({style_class: 'damla-cover', icon_size: 48});
        const texts = new St.BoxLayout({
            vertical: true, x_expand: true, y_align: Clutter.ActorAlign.CENTER,
        });
        this._title = label('damla-title');
        this._artist = label('damla-subtitle');
        texts.add_child(this._title);
        texts.add_child(this._artist);
        this._previous = iconButton('media-skip-backward-symbolic', () => player.previous());
        this._play = iconButton('media-playback-start-symbolic', () => player.playPause(), 20);
        this._next = iconButton('media-skip-forward-symbolic', () => player.next());
        for (const child of [this._cover, texts, this._previous, this._play, this._next])
            row.add_child(child);
        this._row = row;
        this.actor.add_child(row);

        player.connectObject(
            'changed', () => this._syncMedia(),
            'closed', () => {
                row.hide();
                this.onResize?.();
            }, this.actor);
        this._syncMedia();
    }

    _syncMedia() {
        const {trackTitle, trackArtists, trackCoverUrl, status, canGoPrevious, canGoNext} = this._player;
        this._title.text = trackTitle;
        this._artist.text = trackArtists.join(', ');
        this._artist.visible = this._artist.text !== '';
        this._cover.gicon = trackCoverUrl
            ? new Gio.FileIcon({file: Gio.File.new_for_uri(trackCoverUrl)})
            : new Gio.ThemedIcon({name: 'audio-x-generic-symbolic'});
        this._play.child.icon_name = status === 'Playing'
            ? 'media-playback-pause-symbolic' : 'media-playback-start-symbolic';
        for (const [button, can] of [[this._previous, canGoPrevious], [this._next, canGoNext]]) {
            button.reactive = !!can;
            button.opacity = can ? 255 : 90;
        }
    }
}

/// Kaydırıcılar, Ubuntu'nun hızlı ayar düğmeleri, pil ve sistem düğmeleri.
export class StatusContent extends Content {
    constructor(battery, arranger, groups) {
        super(STATUS_WIDTH);
        const close = () => this.onClose?.();
        this.page = null;
        this.main = new St.BoxLayout({style_class: 'damla-stack', vertical: true});
        this._outgoing = null;
        this._shift = new Spring(0, 170, 26);
        this._views = new St.Widget({layout_manager: new ViewLayout(), x_expand: true});
        this._views.add_child(this.main);
        this._views.layout_manager.show(this.main);
        this.actor.add_child(this._views);
        this.actor.connect('captured-event', (_a, event) => this._swallow(event));
        this._buildVolume();
        this.sliders = shellSliders().map(item => this._mirrorSlider(item));
        this.tiles = new Tiles(STATUS_WIDTH - 2 * PADDING, {
            close, resized: () => this.onResize?.(), openPage: (Page, item) => this.openPage(Page, item),
        });
        this.main.add_child(this.tiles.actor);
        this.layouts = new LayoutRow(arranger, close);
        this.main.add_child(this.layouts.actor);
        this.groups = new GroupRow(groups, {close, openPage: (Page, item) => this.openPage(Page, item)});
        this.main.add_child(this.groups.actor);
        this._buildBattery(battery);
        this.system = systemButtons(close, iconButton);
        this.main.add_child(this.system);
        this._buildFooter();
        this._syncVolume();
        this._syncBattery();
        watch('language', () => this._translate(), this);
        this.actor.connect('destroy', () => unwatch(this));
    }

    /// Ubuntu'nun ayar dişlisiyle karışmasın diye adı yazar.
    _buildFooter() {
        const row = new St.BoxLayout({style_class: 'damla-footer-row'});
        row.add_child(new St.Icon({icon_name: 'emblem-system-symbolic', icon_size: 14, y_align: Clutter.ActorAlign.CENTER}));
        this._settingsLabel = new St.Label({text: t('Damla ayarları'), y_align: Clutter.ActorAlign.CENTER});
        row.add_child(this._settingsLabel);
        this.settings = new St.Button({
            style_class: 'damla-footer', child: row, x_align: Clutter.ActorAlign.CENTER, accessible_name: t('Damla ayarları'),
        });
        this.settings.connect('clicked', () => this.openPage(SettingsPage, null));
        this.main.add_child(this.settings);
    }

    /// Dil ayarlar sayfasından değişince arkadaki ana sayfa da çevrilir.
    _translate() {
        this._settingsLabel.text = this.settings.accessible_name = t('Damla ayarları');
        this.tiles.translate();
        this.layouts.translate();
        this.groups.translate();
        this.sliders.forEach(s => s.sync());
        this._showVolume();
        this._syncBattery();
    }

    /// Ana sayfanın yerine, damla kapanmadan, verilen öğenin listesini getirir.
    openPage(Page, item) {
        if (this.page)
            return;
        this._dropOutgoing();
        const content = this;
        this.page = new Page(item, {
            get root() {
                return content.actor.get_parent();
            },
            back: () => this._closePage(),
            close: () => this.onClose?.(),
            resized: () => this.onResize?.(),
        });
        this._views.add_child(this.page.actor);
        this._show(this.page.actor, SHIFT);
    }

    _closePage() {
        if (!this.page)
            return;
        this.page.leave();
        this._outgoing = this.page;
        this.page = null;
        this.main.show();
        this._show(this.main, 0);
    }

    _dropOutgoing() {
        this._outgoing?.actor.destroy();
        this._outgoing = null;
    }

    _show(view, target) {
        this._shift.target = target;
        this.moving = true;
        this._views.layout_manager.show(view);
        this._drawViews();
        this.onResize?.();
    }

    step(dt) {
        if (!this.moving)
            return;
        this._shift.step(dt);
        if (this._shift.settled)
            this.settle();
        else
            this._drawViews();
    }

    settle() {
        if (!this.moving)
            return;
        this.moving = false;
        this._shift.settle();
        if (this.page)
            this.main.hide();
        else
            this._dropOutgoing();
        this._drawViews();
    }

    /// Ana sayfa sola çekilip söner, liste sağdan gelip belirir; geri dönüş tersidir.
    _drawViews() {
        const p = clamp01(this._shift.value / SHIFT);
        this.main.translation_x = -24 * p;
        this.main.opacity = 255 * clamp01(1 - p / 0.5);
        const page = (this.page ?? this._outgoing)?.actor;
        page?.set({translation_x: 28 * (1 - p), opacity: 255 * clamp01((p - 0.35) / 0.65)});
    }

    /// Çift tıklamanın ikincisi yeni gelen sayfada bir ağa ya da aygıta basmasın
    _swallow(event) {
        const early = this.moving && Math.abs(this._shift.target - this._shift.value) > SHIFT * 0.2;
        return early && event.type() === Clutter.EventType.BUTTON_PRESS
            ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
    }

    /// Damla kapanmaya başlarken: bekleyen şifre isteğini ve taramayı bırak
    leave() {
        this.page?.leave();
    }

    _mirrorSlider(item) {
        const row = new St.BoxLayout({style_class: 'damla-row'});
        const button = iconButton(null, () => item.emit('icon-clicked'), 18);
        const slider = new Slider(item.slider.value);
        slider.x_expand = true;
        slider.y_align = Clutter.ActorAlign.CENTER;
        slider.connect('drag-begin', () => (this.busy = true));
        slider.connect('drag-end', () => (this.busy = false));
        const percent = label('damla-percent');
        const flags = GObject.BindingFlags.SYNC_CREATE;
        item.slider.bind_property('value', slider, 'value', flags | GObject.BindingFlags.BIDIRECTIONAL);
        item.bind_property('icon-reactive', button, 'reactive', flags);
        const sync = () => {
            percent.text = t('%{}', Math.round(slider.value * 100));
            button.child.gicon = item.gicon ?? new Gio.ThemedIcon({name: item.icon_name ?? 'image-missing-symbolic'});
            if (row.visible !== item.visible) {
                row.visible = item.visible;
                this.onResize?.();
            }
        };
        slider.connect('notify::value', sync);
        item.connectObject('notify::icon-name', sync, 'notify::gicon', sync, 'notify::visible', sync, row);
        for (const child of [button, slider, percent])
            row.add_child(child);
        this.main.add_child(row);
        sync();     // eklenen parça görünür olur; gizleme sonra gelmeli
        return {row, slider, item, sync};
    }

    _buildVolume() {
        this._volumeRow = new St.BoxLayout({style_class: 'damla-row'});
        this._mute = iconButton('audio-volume-high-symbolic', () => {
            this._stream?.change_is_muted(!this._stream.is_muted);
        }, 18);
        this._slider = new Slider(0);
        this._slider.x_expand = true;
        this._slider.y_align = Clutter.ActorAlign.CENTER;
        this._volumeText = label('damla-percent');
        for (const child of [this._mute, this._slider, this._volumeText])
            this._volumeRow.add_child(child);
        this.main.add_child(this._volumeRow);

        this._mixer = getMixerControl();
        this._slider.connect('notify::value', () => this._slid());
        this._slider.connect('drag-begin', () => (this.busy = true));
        this._slider.connect('drag-end', () => (this.busy = false));
        this._mixer.connectObject(
            'state-changed', () => this._syncVolume(),
            'default-sink-changed', () => this._syncVolume(), this.actor);
    }

    _slid() {
        if (this._syncing || !this._stream)
            return;
        this._stream.volume = this._slider.value * this._mixer.get_vol_max_norm();
        if (this._stream.is_muted && this._slider.value > 0)
            this._stream.change_is_muted(false);
        this._stream.push_volume();
        this._showVolume();
    }

    _syncVolume() {
        const stream = this._mixer.get_default_sink();
        if (stream !== this._stream) {
            this._stream?.disconnectObject(this.actor);
            this._stream = stream;
            stream?.connectObject(
                'notify::volume', () => this._showVolume(),
                'notify::is-muted', () => this._showVolume(), this.actor);
        }
        this._volumeRow.visible = !!stream;
        this._showVolume();
        this.onResize?.();
    }

    _showVolume() {
        if (!this._stream)
            return;
        const {volume, is_muted: muted} = this._stream;
        const value = muted ? 0 : volume / this._mixer.get_vol_max_norm();
        if (!this.busy) {
            this._syncing = true;
            this._slider.value = Math.min(value, 1);
            this._syncing = false;
        }
        this._volumeText.text = t('%{}', Math.round(value * 100));
        const level = value <= 0 ? 'muted' : value < 0.34 ? 'low' : value < 0.67 ? 'medium' : 'high';
        this._mute.child.icon_name = `audio-volume-${level}-symbolic`;
    }

    _buildBattery(battery) {
        this._battery = battery;
        this._batteryBox = new St.BoxLayout({style_class: 'damla-battery', vertical: true});
        const row = new St.BoxLayout({style_class: 'damla-row'});
        this._batteryIcon = new St.Icon({icon_size: 18, style_class: 'damla-battery-icon'});
        this._batteryPercent = label('damla-title');
        this._batteryText = label('damla-subtitle', {
            x_expand: true, x_align: Clutter.ActorAlign.END,
        });
        for (const child of [this._batteryIcon, this._batteryPercent, this._batteryText])
            row.add_child(child);
        this._track = new St.Widget({style_class: 'damla-track', x_expand: true});
        this._fill = new St.Widget({style_class: 'damla-fill'});
        this._track.add_child(this._fill);
        this._batteryBox.add_child(row);
        this._batteryBox.add_child(this._track);
        this.main.add_child(this._batteryBox);

        battery.onChanged = () => this._syncBattery();
        this.actor.connect('destroy', () => {
            if (battery.onChanged)
                battery.onChanged = null;
        });
    }

    _syncBattery() {
        const state = this._battery.state;
        this._batteryBox.visible = !!state;
        if (state) {
            this._batteryIcon.icon_name = state.icon;
            this._batteryPercent.text = t('%{}', state.percent);
            this._batteryText.text = state.text;
            this._fill.style_class = `damla-fill${state.charging ? ' charging' : state.low ? ' low' : ''}`;
            this._fill.set_size((STATUS_WIDTH - 2 * PADDING) * state.percent / 100, 6);
        }
        this.onResize?.();
    }
}
