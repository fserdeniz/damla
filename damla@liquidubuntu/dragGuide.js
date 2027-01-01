import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const FILES = 'org.gnome.Nautilus.desktop';
const TICK = 50;
const REVEAL_DWELL = 200;   // ekranın alt kenarında: gizli dock'u aç (ms)
const ICON_DWELL = 350;     // ikonun üstünde: damlaları çıkar (ms)
const CARD_DWELL = 500;     // kartın üstünde: pencereyi imlecin altına getir (ms)
const NUDGE = 12;           // pencere gelince imleci dürtme aralığı (ms)
const NUDGES = 50;          // dürtme sayısı (çift olmalı ki imleç yerinde kalsın)
const STUCK_DELAY = 1200;   // iptal animasyonu (500 ms) bittikten sonra artık pencere arama (ms)
const RETURN_DELAY = 700;   // bıraktıktan sonra pencere yerine dönmeden önce (ms)

/// Elde dosya (ya da metin, resim) varken dock'tan pencere seçtirir.
///
/// Kabuk dışarıdan gelen bırakmayı teslim alamaz. Bu yüzden seçilen pencere
/// imlecin altına getirilir; bırakma doğrudan uygulamaya gider.
export class DragGuide {
    /// host: {docks(), icons(), openFor(icon, dock), closeDrops(), drops, folders}
    constructor(host) {
        this._host = host;
        this._returns = new Map();
        this._pointer = Clutter.get_default_backend().get_default_seat()
            .create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        this._selection = global.display.get_selection();
        this._selectionId = this._selection.connect('owner-changed', (_s, type, source) => {
            if (type === Meta.SelectionType.SELECTION_DND && source)
                this._begin();
        });
    }

    destroy() {
        this._selection.disconnect(this._selectionId);
        this._stop();
        this._stopNudging();
        if (this._stuckId)
            GLib.source_remove(this._stuckId);
        this._stuckId = 0;
        this._pointer = null;
        for (const window of [...this._returns.keys()])
            this._giveBack(window, false);
    }

    /// Sürükleme sürüyor ya da taşınan pencere henüz yerine dönmedi
    get busy() {
        return !!this._tickId || this._returns.size > 0;
    }

    /// Pencere imlecin altına getirildi, henüz dönmedi
    isAway(window) {
        return this._returns.has(window);
    }

    /// Sürükleyen uygulama hedefi yalnızca imleç hareket edince arar. Pencere duran
    /// imlecin altına gelince haberi olsun diye imleç bir piksel gidip gelir; yoksa
    /// bırakılan dosya kaybolur ve sürükleme kaynağı kilitli kalır.
    _nudge() {
        this._stopNudging();
        let left = NUDGES;
        this._nudgeId = GLib.timeout_add(GLib.PRIORITY_HIGH, NUDGE, () => {
            left--;
            this._pointer.notify_relative_motion(GLib.get_monotonic_time(), left % 2 ? 1 : -1, 0);
            // Tek adımda durursa imleç bir piksel kaymış kalır
            if (left > 0 && (this._tickId || left % 2))
                return GLib.SOURCE_CONTINUE;
            this._nudgeId = 0;
            return GLib.SOURCE_REMOVE;
        });
    }

    _stopNudging() {
        if (this._nudgeId)
            GLib.source_remove(this._nudgeId);
        this._nudgeId = 0;
    }

    _begin() {
        if (this._tickId)
            return;
        this._dwell = {key: null, time: 0};
        this._pressed = false;
        this._waited = 0;
        this._host.folders.begin();
        this._tickId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TICK, () => this._tick());
    }

    _stop() {
        if (this._tickId) {
            GLib.source_remove(this._tickId);
            this._host.folders.end();
        }
        this._tickId = 0;
        this._releaseDock();
    }

    /// Aynı yerde bekleme süresi doldu mu? Her bekleyiş bir kez sonuç verir.
    _dwelled(key, limit) {
        if (this._dwell.key !== key)
            this._dwell = {key, time: 0};
        const before = this._dwell.time;
        this._dwell.time += TICK;
        return before < limit && this._dwell.time >= limit;
    }

    _tick() {
        const [x, y, mods] = global.get_pointer();
        if (!(mods & Clutter.ModifierType.BUTTON1_MASK)) {
            // Sahiplik sinyali düğme durumundan önce gelebilir
            this._waited += TICK;
            if (!this._pressed && this._waited < 300)
                return GLib.SOURCE_CONTINUE;
            this._tickId = 0;
            this._end();
            return GLib.SOURCE_REMOVE;
        }
        this._pressed = true;
        if (Main.overview.visible)
            return GLib.SOURCE_CONTINUE;

        const {drops} = this._host;
        const card = drops?.cardAt(x, y) ?? null;
        drops?.setHot(card);
        if (card) {
            if (this._dwelled(card, CARD_DWELL))
                this._bring(card.window, x, y);
            return GLib.SOURCE_CONTINUE;
        }

        const {folders} = this._host;
        const [icon, dock] = this._iconAt(x, y);
        if (icon) {
            this._holdDock(dock);
            if (this._dwelled(icon, ICON_DWELL) && drops?.icon !== icon) {
                folders.close();
                this._host.openFor(icon, dock);
                if (icon.app.get_id() === FILES)
                    this._openPlaces(icon);
            }
            return GLib.SOURCE_CONTINUE;
        }

        if (folders.tick(x, y, TICK)) {
            this._dwelled(folders, Infinity);
            return GLib.SOURCE_CONTINUE;
        }

        const edge = this._host.docks().find(d => this._atEdge(d, x, y));
        if (edge) {
            if (this._dwelled(edge, REVEAL_DWELL))
                this._holdDock(edge);
            return GLib.SOURCE_CONTINUE;
        }

        this._dwelled(null, Infinity);
        if (this._held && !drops && !this._overDock(this._held, y))
            this._releaseDock();
        return GLib.SOURCE_CONTINUE;
    }

    /// Ubuntu'nun masaüstü simgeleri programı, iptal edilen sürüklemenin görünmez penceresini
    /// bellek temizliğine kadar simgenin üstünde bırakıyor ve simge tıklanamıyor. Pencere
    /// hâlâ duruyorsa program kapatılır; kendi eklentisi onu hemen yeniden açar.
    _freeDesktopIcon() {
        const manager = Main.extensionManager;
        const ding = manager.getUuids().filter(uuid => uuid.startsWith('ding@'))
            .map(uuid => manager.lookup(uuid)?.stateObj?.data?.currentProcess?.subprocess)
            .find(process => process?.get_identifier());
        if (!ding)
            return;
        const pid = Number(ding.get_identifier());
        const stuck = global.get_window_actors().some(({metaWindow: w}) =>
            w?.get_window_type() === Meta.WindowType.DND && w.get_pid() === pid);
        if (stuck)
            ding.send_signal(15);
    }

    _watchDesktopIcon() {
        if (this._stuckId)
            GLib.source_remove(this._stuckId);
        this._stuckId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, STUCK_DELAY, () => {
            this._stuckId = 0;
            // Yeni bir sürükleme başladıysa onun bitişinde yeniden bakılır
            if (!this._tickId)
                this._freeDesktopIcon();
            return GLib.SOURCE_REMOVE;
        });
    }

    _end() {
        this._host.folders.end();
        this._watchDesktopIcon();
        this._host.closeDrops();
        this._releaseDock();
        for (const [window, entry] of this._returns) {
            entry.timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, RETURN_DELAY, () => {
                entry.timeoutId = 0;
                this._giveBack(window, true);
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    /// Dosyalar'ın pencere kartlarının yanında klasörler de açılır.
    _openPlaces(icon) {
        const [x, y] = icon.get_transformed_position();
        const [width, height] = icon.get_transformed_size();
        const cards = this._host.drops?.actor ?? null;
        this._host.folders.openPlaces({x, y, width, height},
            cards && {x: cards.x, y: cards.y, width: cards.width, height: cards.height})
            .catch(e => logError(e, 'Damla: klasörler'));
    }

    _iconAt(x, y) {
        for (const [icon, dock] of this._host.icons()) {
            if (!icon.mapped)
                continue;
            const [ix, iy] = icon.get_transformed_position();
            const [w, h] = icon.get_transformed_size();
            if (x >= ix && x < ix + w && y >= iy && y < iy + h)
                return [icon, dock];
        }
        return [null, null];
    }

    _atEdge(dock, x, y) {
        const m = Main.layoutManager.monitors[dock.monitorIndex];
        if (!m || !dock.isHorizontal || y < m.y + m.height - 2 || y >= m.y + m.height)
            return false;
        const [left] = dock.dash.get_transformed_position();
        return x >= Math.max(m.x, left) && x < left + dock.dash.width;
    }

    _overDock(dock, y) {
        const m = Main.layoutManager.monitors[dock.monitorIndex];
        return m && y >= m.y + m.height - dock.height - 12;
    }

    _holdDock(dock) {
        if (this._held === dock)
            return;
        this._releaseDock();
        this._held = dock;
        dock._onMenuOpened();
        dock._animateIn(0.2, 0);
    }

    _releaseDock() {
        const dock = this._held;
        this._held = null;
        if (dock && this._host.docks().includes(dock))
            dock._onMenuClosed();
    }

    /// Pencereyi öne alır; imleç dışında kalıyorsa altına taşır.
    _bring(window, x, y) {
        this._host.closeDrops();
        this._releaseDock();
        Main.activateWindow(window);
        this._nudge();

        const frame = window.get_frame_rect();
        const inside = x >= frame.x && x < frame.x + frame.width &&
            y >= frame.y && y < frame.y + frame.height;
        if (inside || !window.allows_move())
            return;

        const area = Main.layoutManager.getWorkAreaForMonitor(global.display.get_current_monitor());
        const fit = (center, size, start, length) => Math.round(
            Math.max(start, Math.min(center - size / 2, start + length - size)));
        if (!this._returns.has(window)) {
            this._returns.set(window, {
                x: frame.x, y: frame.y, timeoutId: 0,
                unmanagedId: window.connect('unmanaged', () => this._forget(window)),
            });
        }
        this._glide(window,
            fit(x, frame.width, area.x, area.width), fit(y, frame.height, area.y, area.height));
        const moved = window.get_frame_rect();
        Object.assign(this._returns.get(window), {toX: moved.x, toY: moved.y});
    }

    _forget(window) {
        const entry = this._returns.get(window);
        if (!entry)
            return null;
        if (entry.timeoutId)
            GLib.source_remove(entry.timeoutId);
        window.disconnect(entry.unmanagedId);
        this._returns.delete(window);
        return entry;
    }

    _giveBack(window, animate) {
        const entry = this._forget(window);
        const frame = window.get_frame_rect();
        // Bu arada kullanıcı taşıdıysa dokunma
        if (!entry || frame.x !== entry.toX || frame.y !== entry.toY)
            return;
        if (animate)
            this._glide(window, entry.x, entry.y);
        else
            window.move_frame(true, entry.x, entry.y);
    }

    _glide(window, x, y) {
        const from = window.get_frame_rect();
        window.move_frame(true, x, y);
        const actor = window.get_compositor_private();
        if (!actor)
            return;
        actor.translation_x = from.x - x;
        actor.translation_y = from.y - y;
        actor.ease({
            translation_x: 0, translation_y: 0, duration: 260,
            mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
        });
    }
}
