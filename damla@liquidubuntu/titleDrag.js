import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {getPointerWatcher} from 'resource:///org/gnome/shell/ui/pointerWatcher.js';

import {shownRects} from './bondGlass.js';
import {read} from './settings.js';

const BAND = 35;            // başlık sayılan üst şerit (px)
const LOOK = 50;            // imleç başlıktan uzaktayken bakma aralığı (ms)
const TICK = 12;            // başlıktayken ve sürüklerken (ms)
const REST = 2000;          // imleç başlıkta bu kadar durursa bakmaya ara verilir (ms)
const PULL = 10;            // bundan azı tıklamadır (px)
const PULL_DOWN = 24;       // tam ekran pencereyi indirmek için aşağı çekme (px)
const GRACE = 70;           // uygulamanın kendi sürüklemesini başlatması için tanınan süre (ms)
const LATE = 1500;          // uygulama yanıt vermekte bu kadar gecikmiş olabilir (ms)
const ABOVE = 40;           // sürüklerken pencere imlecin bu kadar altındadır; hızlı çekişte de dışarıda kalsın (px)

const MENUS = [Meta.WindowType.POPUP_MENU, Meta.WindowType.DROPDOWN_MENU, Meta.WindowType.COMBO];

const clock = () => GLib.get_monotonic_time() / 1000;
const held = mods => !!(mods & Clutter.ModifierType.BUTTON1_MASK);

/// Başlığını düğmelerle dolduran uygulamaların penceresi başlığın her yerinden sürüklenir.
///
/// X11'de uygulamaya giden tıklamalar kabuğa uğramaz; burada yalnızca imleç izlenir. Uygulama
/// sürüklemeye kendisi karşılık vermezse pencere taşınır. Tıklamalara hiç karışılmaz.
export class TitleDrag {
    constructor() {
        this._tickId = 0;
        this._press = null;     // basılı tutulan başlık
        this._drag = null;      // süren taşıma
        this._blocked = false;  // düğme bırakılana kadar karışma
        this._last = null;      // imlecin son yeri ve oraya geldiği an
        if (Meta.is_wayland_compositor())
            return;
        this._watch = getPointerWatcher().addWatch(LOOK, (x, y) => this._look(x, y));
        // Dosya ya da sekme sürüklemesi başladı
        global.display.get_selection().connectObject('owner-changed', (_s, type) => {
            if (type === Meta.SelectionType.SELECTION_DND)
                this._giveUp();
        }, this);
        global.display.connectObject('window-created', (_d, window) => {
            if (MENUS.includes(window.get_window_type()))
                this._giveUp();
        }, 'grab-op-begin', (_d, window) => {
            // Uygulama taşımayı gecikerek de olsa kendisi başlattı
            if (!this._telling && this._drag?.window === window)
                this._drag.native = true;
        }, 'grab-op-end', () => {
            if (!this._telling && this._drag?.native) {
                this._settle();
                this._blocked = true;
            }
        }, this);
    }

    destroy() {
        this._watch?.remove();
        global.display.get_selection().disconnectObject(this);
        global.display.disconnectObject(this);
        if (this._tickId)
            GLib.source_remove(this._tickId);
        this._tickId = 0;
        this._drop();
    }

    /// Uygulama basılan yere kendisi karşılık veriyor. Geç kaldıysa pencere eski yerine döner.
    _giveUp() {
        const drag = this._drag;
        if (drag && !drag.native && clock() - drag.time < LATE) {
            drag.rect = drag.home;
            this._drop();
            if (drag.full)
                drag.window.maximize(Meta.MaximizeFlags.BOTH);
        } else if (!this._press) {
            return;
        }
        this._press = null;
        this._blocked = true;
    }

    _look(x, y) {
        if (this._tickId)
            return;
        const from = this._last;
        this._last = null;
        if (!read('title-drag') || !(from || this._overTitle(x, y)))
            return;
        // Başlıkta dinlenen imleç kıpırdadı ve düğme basılı: dinlendiği yerde basılmıştır.
        // Başka yerde basılıp buraya gelindiyse bu bir başlık sürüklemesi değildir.
        this._blocked = held(global.get_pointer()[2]);
        if (this._blocked && from)
            this._begin(from.x, from.y);
        this._tickId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TICK, () => this._tick());
    }

    get _band() {
        return BAND * St.ThemeContext.get_for_stage(global.stage).scale_factor;
    }

    /// Ucuz ön eleme; hangi pencere olduğuna basınca bakılır
    _overTitle(x, y) {
        const band = this._band;
        return global.get_window_actors().some(({visible, metaWindow: w}) => {
            if (!visible || w.get_window_type() !== Meta.WindowType.NORMAL)
                return false;
            const r = w.get_frame_rect();
            return y >= r.y && y < r.y + band && x >= r.x && x < r.x + r.width;
        });
    }

    _tick() {
        const [x, y, mods] = global.get_pointer();
        if (this._drag) {
            // Uygulamanınki sürüyorsa bitişini 'grab-op-end' bildirir
            if (held(mods) || this._drag.native && global.display.is_grabbed())
                this._move(x, y);
            else
                this._drop();
            return GLib.SOURCE_CONTINUE;
        }
        if (held(mods)) {
            if (this._press)
                this._pull(x, y);
            else if (!this._blocked)
                this._begin(x, y);
            return GLib.SOURCE_CONTINUE;
        }
        this._press = null;
        this._blocked = false;
        const over = this._overTitle(x, y), time = clock();
        if (x !== this._last?.x || y !== this._last.y)
            this._last = {x, y, time};
        if (over && time - this._last.time < REST)
            return GLib.SOURCE_CONTINUE;
        if (!over)
            this._last = null;
        this._tickId = 0;
        return GLib.SOURCE_REMOVE;
    }

    _begin(x, y) {
        this._blocked = true;
        const window = this._windowAt(x, y);
        if (!window)
            return;
        const frame = window.get_frame_rect();
        if (y < frame.y || y >= frame.y + this._band)
            return;
        this._blocked = false;
        this._press = {window, x, y, frame, since: 0};
    }

    _windowAt(x, y) {
        if (Main.modalCount || Main.overview.visible || global.display.is_grabbed() || this._overText())
            return null;
        let actor = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
        while (actor && !(actor instanceof Meta.WindowActor))
            actor = actor.get_parent();
        const window = actor?.metaWindow;
        return window?.get_window_type() === Meta.WindowType.NORMAL && !window.is_override_redirect() &&
            window.allows_move() && !window.is_fullscreen() && !this._hasTabs(window) ? window : null;
    }

    /// Yazı alanında basılı çekmek metin seçer. Yazı imlecinin (ve boyutlandırma oklarının)
    /// etkin noktası ortasındadır, ok ve el imlecininki kenarda.
    _overText() {
        const tracker = Meta.CursorTracker.get_for_display(global.display), sprite = tracker.get_sprite();
        if (!sprite)
            return false;
        const [hotX, hotY] = tracker.get_hot();
        return [hotX / sprite.get_width(), hotY / sprite.get_height()].every(v => v > 0.36 && v < 0.64);
    }

    /// Tarayıcıların başlığında sekmeler durur; onlar da sürüklenir.
    _hasTabs(window) {
        const info = Shell.WindowTracker.get_default().get_window_app(window)?.app_info;
        return !!info?.get_categories()?.split(';').includes('WebBrowser');
    }

    _pull(x, y) {
        const press = this._press, {window, frame} = press;
        if (!window.get_compositor_private() || global.display.is_grabbed() || !window.get_frame_rect().equal(frame)) {
            this._giveUp();     // uygulama kendisi taşıyor
            return;
        }
        const far = window.get_maximized() ? y - press.y >= PULL_DOWN : Math.hypot(x - press.x, y - press.y) >= PULL;
        if (!far)
            return;
        const time = clock();
        press.since ||= time;
        if (time - press.since >= GRACE)
            this._take(x, y);
    }

    _take(x, y) {
        const {window, frame, ...from} = this._press, across = (from.x - frame.x) / frame.width;
        const full = window.get_maximized() === Meta.MaximizeFlags.BOTH;
        this._press = null;
        this._restoreSize(window);
        const {width} = window.get_frame_rect(), dy = from.y - frame.y;
        this._drag = {
            window, full, time: clock(), home: frame, dy, dx: width === frame.width ? from.x - frame.x : Math.round(across * width),
            goneId: window.connect('unmanaging', () => this._drop(false)),
        };
        // Camla birleştirme ve kenara yaslama, pencere başlığından tutulmuş gibi çalışsın
        this._tell('grab-op-begin', window);
        this._move(x, y);
    }

    /// Büyütülmüş ya da yaslanmış pencere tutulunca eski boyuna döner.
    _restoreSize(window) {
        if (window.get_maximized()) {
            Main.wm.skipNextEffect(window.get_compositor_private());
            window.unmaximize(Meta.MaximizeFlags.BOTH);
        }
        if (!window.isTiled)
            return;
        const size = window.untiledRect, {x, y} = window.get_frame_rect();
        window.isTiled = false;
        window.tiledRect = window.untiledRect = null;
        if (size)
            window.move_resize_frame(true, x, y, size.width, size.height);
    }

    /// Pencere gerçekte imlecin altında, ekranda yerinde durur: düğme bırakılınca uygulama
    /// bunu pencerenin dışında görür ve basılan düğmeyi çalıştırmaz.
    _move(x, y) {
        const {window, dx, dy} = this._drag, {width, height} = window.get_frame_rect();
        const work = Main.layoutManager.getWorkAreaForMonitor(global.display.get_current_monitor());
        const rect = this._drag.rect = {x: x - dx, y: Math.max(y - dy, work.y), width, height};
        shownRects.set(window, rect);
        const actor = window.get_compositor_private();
        if (this._drag.native)
            actor.translation_x = rect.x - window.get_frame_rect().x;
        else
            window.move_frame(true, rect.x, y + ABOVE);
        actor.translation_y = rect.y - window.get_frame_rect().y;
    }

    _tell(signal, window) {
        this._telling = true;
        global.display.emit(signal, window, Meta.GrabOp.MOVING);
        this._telling = false;
    }

    _drop(alive = true) {
        const drag = this._drag;
        if (!drag)
            return;
        this._settle(alive);
        if (!drag.native)       // uygulamanınki kendi bitişini haber verir
            this._tell('grab-op-end', drag.window);
    }

    /// Pencereyi göründüğü yere gerçekten koyar.
    _settle(alive = true) {
        const {window, rect, goneId} = this._drag;
        this._drag = null;
        window.disconnect(goneId);
        shownRects.delete(window);
        if (alive) {
            const actor = window.get_compositor_private();
            window.move_frame(true, rect.x, rect.y);
            actor.translation_x = actor.translation_y = 0;
        }
    }
}
