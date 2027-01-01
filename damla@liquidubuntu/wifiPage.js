import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import NM from 'gi://NM';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {t} from './i18n.js';
import {ListPage} from './listPage.js';
import {label} from './widgets.js';

const GIVE_UP = 30000;      // bağlanma denemesini bırakma (ms)

/// NetworkManager'ın sorduğu Wi-Fi şifresinin anahtarı; bu sayfanın soramayacağı türlerde null
function secretKey(connection, settingName) {
    const security = connection.get_setting_wireless_security();
    if (!security || settingName !== '802-11-wireless-security')
        return null;
    if (['wpa-psk', 'sae'].includes(security.key_mgmt))
        return 'psk';
    if (security.key_mgmt === 'none')
        return `wep-key${security.wep_tx_keyidx}`;
    return null;
}

function validSecret(key, value) {
    if (key !== 'psk')
        return value.length > 0;
    return value.length === 64 ? /^[0-9a-fA-F]+$/.test(value) : value.length >= 8 && value.length <= 63;
}

/// Damlanın içindeki Wi-Fi sayfası: ağ listesi ve şifre sorma.
/// Ağlar kabuğun kendi Wi-Fi düğmesinden okunur, bağlanmayı NetworkManager yapar.
export class WifiPage extends ListPage {
    constructor(toggle, host) {
        super(toggle, host);
        this._pending = this._failed = this._prompt = null;
        this._buildPrompt();
        this._takeOverPasswords();
        toggle.connectObject('activation-failed', () => this._fail(), this.actor);
        toggle._startScanning();
        this._start();
    }

    get title() {
        return 'Wi-Fi';
    }

    get on() {
        return this._toggle.checked;
    }

    get emptyText() {
        return this.on ? t('Ağlar aranıyor…') : t('Wi-Fi kapalı');
    }

    /// Şifre yazılırken ve bağlanırken imleç uzaklaşsa da damla kapanmasın
    get busy() {
        return !!(this._prompt || this._pending);
    }

    _onLeave() {
        this._cancelPrompt();
        this._toggle._stopScanning();
        if (this._agent)
            delete this._agent._handleRequest;     // sınıftaki özgün yöntem geri gelir
        this._agent = null;
        this._pending = null;
    }

    _goBack() {
        if (this._prompt)
            this._cancelPrompt();
        else
            this._host.back();
    }

    _buildPrompt() {
        this._form = new St.BoxLayout({style_class: 'damla-stack', vertical: true});
        this._hint = label('damla-subtitle');
        this.entry = new St.PasswordEntry({
            style_class: 'damla-entry', hint_text: t('Şifre'), can_focus: true, x_expand: true,
        });
        this.entry.clutter_text.connect('text-changed', () => this._syncForm());
        this.entry.clutter_text.connect('activate', () => this._submit());
        this.entry.clutter_text.connect('key-press-event', (_a, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            this._cancelPrompt();
            return Clutter.EVENT_STOP;
        });
        const buttons = new St.BoxLayout({style_class: 'damla-row', x_align: Clutter.ActorAlign.END, x_expand: true});
        this.cancel = new St.Button({style_class: 'damla-text-button', label: t('Vazgeç')});
        this.cancel.connect('clicked', () => this._cancelPrompt());
        this.connect = new St.Button({style_class: 'damla-text-button suggested', label: t('Bağlan')});
        this.connect.connect('clicked', () => this._submit());
        buttons.add_child(this.cancel);
        buttons.add_child(this.connect);
        for (const child of [this._hint, this.entry, buttons])
            this._form.add_child(child);
        this.actor.add_child(this._form);
    }

    _networks() {
        const items = [...this._toggle._items?.values() ?? []];
        return items.flatMap(item => [...item._itemSorter].map(i => i.network))
            .filter(n => n.hasAccessPoints())
            .sort((a, b) => b.is_active - a.is_active || b.hasConnections() - a.hasConnections() ||
                b.signal_strength - a.signal_strength);
    }

    /// Etkin bağlantı kuruldu mu, yoksa hâlâ kuruluyor mu?
    _isConnected(network) {
        return network.is_active && [...this._toggle._items?.keys() ?? []].some(device =>
            device.active_connection?.state === NM.ActiveConnectionState.ACTIVATED);
    }

    _status(network, connected) {
        if (connected)
            return t('Bağlı');
        if (network === this._pending || network.is_active)
            return t('Bağlanıyor…');
        if (network === this._failed)
            return t('Bağlanılamadı');
        return network.hasConnections() ? t('Kayıtlı') : '';
    }

    items() {
        return this._networks().map(network => {
            const connected = this._isConnected(network);
            return {
                key: network, name: network.name, locked: network.secure, checked: connected,
                icon: network.icon_name || 'network-wireless-signal-none-symbolic',
                status: this._status(network, connected),
            };
        });
    }

    _refresh() {
        if (this._pending && this._isConnected(this._pending)) {
            this._pending = null;
        } else if (this._pending && !this._prompt &&
            GLib.get_monotonic_time() / 1000 - this._pendingSince > GIVE_UP) {
            this._fail();
            return;
        }
        super._refresh();
    }

    _syncView() {
        const asking = !!this._prompt;
        this._heading.text = asking ? this._prompt.name : this.title;
        this.power.visible = !asking;
        this._form.visible = asking;
        if (asking) {
            this._scroll.hide();
            this._message.hide();
            this._resizeIf('form');
        } else {
            super._syncView();
        }
        if (this._asking !== undefined && asking !== this._asking)
            this._slideIn(asking ? this._form : this._scroll, asking ? 1 : -1);
        this._asking = asking;
    }

    /// Listeden şifreye ve geri geçiş
    _slideIn(view, direction) {
        view.set({opacity: 0, translation_x: 40 * direction});
        view.ease({
            opacity: 255, translation_x: 0, duration: 260, mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
        });
    }

    select(network) {
        if (this._isConnected(network) || network === this._pending)
            return;
        if (!network.hasConnections() && !network.canAutoconnect()) {
            // Kurumsal ağ: kullanıcı adı ve sertifika Ayarlar'da girilir
            this._host.close();
            network.activate();
            return;
        }
        this._failed = null;
        this._tried = false;
        this._pending = network;
        this._pendingSince = GLib.get_monotonic_time() / 1000;
        network.activate();
        this._refresh();
    }

    _fail() {
        if (!this._pending)
            return;
        this._failed = this._pending;
        this._pending = null;
        this._refresh();
    }

    /// Sayfa açıkken buradan başlatılan bağlantının şifresini kabuğun penceresi yerine
    /// bu sayfa sorar. Başka her istek kabuğun kendi yolundan gider.
    _takeOverPasswords() {
        const agent = Main.componentManager?._allComponents?.networkAgent;
        if (!agent?._handleRequest || !agent._dialogs)
            return;
        this._agent = agent;
        const original = agent._handleRequest;
        agent._handleRequest = (id, connection, settingName, ...rest) => {
            const key = secretKey(connection, settingName);
            if (!this._pending || !key)
                original.call(agent, id, connection, settingName, ...rest);
            else
                this._ask(id, connection, key);
        };
    }

    _ask(id, connection, key) {
        const agent = this._agent;
        const ssid = connection.get_setting_wireless()?.get_ssid();
        this._prompt = {
            id, key, agent,
            name: ssid ? NM.utils_ssid_to_utf8(ssid.get_data()) : this._pending.name,
        };
        // NetworkManager isteği geri çekerse kabuk bu nesneyi kapatır ve listesinden siler
        agent._dialogs[id] = {
            close: () => this._closePrompt(id, false),
            destroy: () => {},
            cancel: () => this._cancelPrompt(),
        };
        this._hint.text = this._tried ? t('Şifre yanlış, tekrar deneyin') : t('Bu ağ için şifre gerekli');
        this.entry.text = '';
        this._syncForm();
        this._syncView();
        this._grab ??= Main.pushModal(this._host.root, {actionMode: Shell.ActionMode.POPUP});
        this.entry.grab_key_focus();
    }

    _syncForm() {
        const ok = !!this._prompt && validSecret(this._prompt.key, this.entry.text);
        this.connect.reactive = ok;
        this.connect.opacity = ok ? 255 : 110;
    }

    _submit() {
        const prompt = this._prompt;
        if (!prompt || !validSecret(prompt.key, this.entry.text))
            return;
        prompt.agent._native.set_password(prompt.id, prompt.key, this.entry.text);
        prompt.agent._native.respond(prompt.id, Shell.NetworkAgentResponse.CONFIRMED);
        this._pendingSince = GLib.get_monotonic_time() / 1000;
        this._closePrompt(prompt.id);
        this._tried = true;     // aynı ağ yeniden sorarsa şifre yanlıştı
    }

    _cancelPrompt() {
        const prompt = this._prompt;
        if (!prompt)
            return;
        prompt.agent._native.respond(prompt.id, Shell.NetworkAgentResponse.USER_CANCELED);
        this._pending = null;
        this._closePrompt(prompt.id);
    }

    _closePrompt(id, forget = true) {
        if (this._prompt?.id !== id)
            return;
        if (forget)
            delete this._prompt.agent._dialogs[id];
        this._prompt = null;
        this._tried = false;
        this.entry.text = '';
        if (this._grab)
            Main.popModal(this._grab);
        this._grab = null;
        if (!this._left)
            this._refresh();
    }
}
