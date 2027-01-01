import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {t} from './i18n.js';
import {ListPage} from './listPage.js';
import {shellName} from './widgets.js';

// Kabuk gibi: kütüphane yoksa Bluetooth düğmesi de yoktur, eklentinin kalanı çalışır
const {AdapterState, BatteryType} =
    (await import('gi://GnomeBluetooth?version=3.0').catch(() => null))?.default ?? {};

/// Eşlenmiş Bluetooth aygıtları; bağlanma ve ayrılma kabuğun kendi istemcisiyle yapılır.
export class BluetoothPage extends ListPage {
    constructor(toggle, host) {
        super(toggle, host);
        this._client = toggle._client;
        this._pending = new Map();      // aygıt yolu → istenen durum
        this._failed = new Set();
        this.settings = new St.Button({
            style_class: 'damla-text-button', label: t('Yeni aygıt eşle…'), x_align: Clutter.ActorAlign.END,
        });
        this.settings.connect('clicked', () => {
            this._host.close();
            Shell.AppSystem.get_default().lookup_app('gnome-bluetooth-panel.desktop')?.activate();
        });
        this.actor.add_child(this.settings);
        this._client.connectObject(
            'devices-changed', () => this._refresh(),
            'notify::adapter-state', () => this._refresh(), this.actor);
        this._start();
    }

    get title() {
        return 'Bluetooth';
    }

    get on() {
        return this._toggle.checked;
    }

    get emptyText() {
        const state = this._client.adapter_state;
        if (state === AdapterState.TURNING_ON)
            return t('Bluetooth açılıyor…');
        return this.on ? t('Eşlenmiş aygıt yok') : t('Bluetooth kapalı');
    }

    get busy() {
        return this._pending.size > 0;
    }

    _onLeave() {
        this._client.disconnectObject(this.actor);
        this._pending.clear();
    }

    _devices() {
        return [...this._client.getDevices()].filter(d => d.connectable);
    }

    items() {
        return this._devices()
            .sort((a, b) => b.connected - a.connected || a.alias.localeCompare(b.alias))
            .map(device => {
                const key = device.get_object_path();
                const {connected} = device;
                let status = '', action = connected ? t('Bağlantıyı kes') : t('Bağlan');
                if (this._pending.has(key)) {
                    status = this._pending.get(key) ? t('Bağlanıyor…') : t('Ayrılıyor…');
                    action = null;
                } else if (connected) {
                    status = device.battery_type === BatteryType.PERCENTAGE
                        ? t('Bağlı · %{}', Math.round(device.battery_percentage)) : t('Bağlı');
                } else if (this._failed.has(key)) {
                    status = t('Bağlanılamadı');
                    action = null;
                }
                return {
                    key, status, action, name: device.alias, checked: connected,
                    icon: device.icon || 'bluetooth-active-symbolic',
                };
            });
    }

    async select(key) {
        const device = this._devices().find(d => d.get_object_path() === key);
        if (!device || this._pending.has(key))
            return;
        const wanted = !device.connected;
        this._failed.delete(key);
        this._pending.set(key, wanted);
        this._refresh();
        await this._client.toggleDevice(device);    // hata fırlatmaz, sonucu durumdan okunur
        if (this._left)
            return;
        this._pending.delete(key);
        if (wanted && !device.connected)
            this._failed.add(key);
        this._refresh();
    }
}

/// Güç modu seçimi.
export class PowerPage extends ListPage {
    constructor(toggle, host) {
        super(toggle, host);
        this.power.hide();      // açıp kapatılacak bir şey yok, seçim var
        toggle._proxy.connectObject('g-properties-changed', () => this._refresh(), this.actor);
        this._start();
    }

    get title() {
        return t('Güç Modu');
    }

    get on() {
        return true;
    }

    get emptyText() {
        return t('Güç modu kullanılamıyor');
    }

    _onLeave() {
        this._toggle._proxy.disconnectObject(this.actor);
    }

    items() {
        const active = this._toggle._proxy.ActiveProfile;
        return [...this._toggle._profileItems].map(([key, item]) => ({
            key, name: shellName(item.label.text), icon: `power-profile-${key}-symbolic`,
            status: key === active ? t('Seçili') : '', checked: key === active,
        }));
    }

    select(key) {
        if (key !== this._toggle._proxy.ActiveProfile)
            this._toggle._proxy.ActiveProfile = key;
    }
}
