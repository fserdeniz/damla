import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {assign, promote, respace, slots} from './arrange.js';
import {placeWindow, seamOf} from './bondGlass.js';
import {read, unwatch, watch, windowGap} from './settings.js';
import {Spring} from './spring.js';
import {WindowSkin} from './windowSkin.js';

const MAX_WINDOWS = 9;
const FADE = 190;           // eski görüntüden yenisine geçiş (ms)
const STIFFNESS = 150;      // pencerelerin yerlerine akması: salınımsız yay
const DAMPING = 24.5;

const copy = r => ({x: r.x, y: r.y, width: r.width, height: r.height});
// Uygulamalar verilen boyu biraz değiştirebilir; yalnızca elle yapılan taşıma sayılsın
const same = (a, b) => ['x', 'y', 'width', 'height'].every(k => Math.abs(a[k] - b[k]) <= 30);
const isMaximized = w => w.maximized_horizontally || w.maximized_vertically;

/// Pencereleri seçilen düzene sokar ve aralarını camla birleştirir.
export class Arranger {
    constructor(bonds) {
        this._bonds = bonds;
        this._gap = windowGap();
        watch('gap', () => this._regap(), this);
        this._before = null;        // geri almak için: {items: [{window, rect, maximized, result}], links}
        this._flows = new Map();    // pencere -> {skin, springs, drawn}
    }

    destroy() {
        unwatch(this);
        this._endFlow();
        this._forget();
    }

    /// Ana ekrandaki, düzene girebilecek pencereler; en üstteki sonda
    windows(monitor = Main.layoutManager.primaryIndex) {
        const all = global.get_window_actors().map(a => a.metaWindow).filter(w =>
            w.get_window_type() === Meta.WindowType.NORMAL && !w.is_override_redirect() && !w.skip_taskbar &&
            !w.minimized && !w.is_fullscreen() && w.get_monitor() === monitor && w.showing_on_its_workspace() &&
            w.allows_move() && (isMaximized(w) || w.allows_resize()));
        return global.display.sort_windows_by_stacking(all).slice(-MAX_WINDOWS);
    }

    /// Pencereler hâlâ yerlerine akıyor mu
    get busy() {
        return this._flows.size > 0;
    }

    get canUndo() {
        return !!this._before?.items.length;
    }

    /// windows verilmezse ana ekrandakilerin hepsi
    arrange(kind, windows = this.windows()) {
        windows = windows.filter(w => !w.is_fullscreen() && !w.minimized);
        if (windows.length < 2)
            return;
        this._endFlow();
        this._remember(windows);

        const monitor = windows.at(-1).get_monitor();
        const work = Main.layoutManager.getWorkAreaForMonitor(monitor);
        const gap = this._gap;
        const area = {x: work.x + gap, y: work.y + gap, width: work.width - 2 * gap, height: work.height - 2 * gap};
        const focused = windows.includes(global.display.focus_window) ? global.display.focus_window : windows.at(-1);
        const first = slots(kind, windows.length, area, gap);
        let seats = assign(windows.map(w => w.get_frame_rect()), first, area);
        if (read('big-window') === 'front')
            seats = promote(kind, seats, first, windows.indexOf(focused));
        const order = seats.map(i => windows[i]);

        let places = [];
        this._move(windows, () => {
            order.forEach(w => this._loosen(w));
            // Bazı pencereler verilen yere sığacak kadar küçülmez; boyları öğrenilip yeniden bölünür
            const mins = order.map(() => ({width: 0, height: 0}));
            for (let pass = 0; pass < 4; pass++) {
                places = slots(kind, order.length, area, gap, mins);
                let learned = false;
                order.forEach((w, i) => {
                    const p = places[i];
                    const got = placeWindow(w, p.x, p.y, p.width, p.height);
                    for (const side of ['width', 'height']) {
                        if (got[side] > p[side] + 1 && got[side] > mins[i][side]) {
                            mins[i][side] = got[side];
                            learned = true;
                        }
                    }
                });
                if (!learned)
                    break;
            }
            return this._pairs(order, places);
        });
        this._bonds.raise(focused);
        for (const item of this._before.items)
            item.result = copy(item.window.get_frame_rect());
    }

    /// Aralık ayarı değişince birleşik pencereler hemen yeni aralığa geçer.
    _regap() {
        const old = this._gap, gap = this._gap = windowGap(), {links} = this._bonds;
        if (gap === old)
            return;
        this._endFlow();
        const all = [...new Set(links.flatMap(l => [l.a, l.b]))];
        const shown = all.filter(w => !w.minimized && !isMaximized(w) && !w.is_fullscreen() && !w.isTiled);
        const placed = l => shown.includes(l.a) && shown.includes(l.b);
        const kept = this._before?.items.filter(i => i.result && same(i.result, i.window.get_frame_rect())) ?? [];
        this._move(shown, () => {
            for (const group of new Set(shown.map(w => this._bonds.group(w).filter(o => shown.includes(o))[0]))) {
                const windows = this._bonds.group(group).filter(w => shown.includes(w));
                const rects = respace(windows.map(w => w.get_frame_rect()),
                    links.filter(l => placed(l) && windows.includes(l.a)).map(l => [windows.indexOf(l.a), windows.indexOf(l.b), l.axis]),
                    old, gap, Main.layoutManager.getWorkAreaForMonitor(group.get_monitor()));
                windows.forEach((w, i) => placeWindow(w, rects[i].x, rects[i].y, rects[i].width, rects[i].height));
            }
            // Küçültülmüş ya da büyütülmüş olanlar dönünce yeni aralığa oturur
            return links.map(l => [l.a, l.b, l.axis, placed(l)
                ? seamOf(l.a.get_frame_rect(), l.b.get_frame_rect(), l.axis).gap : l.gap + gap - old]);
        }, all);
        for (const item of kept)
            item.result = copy(item.window.get_frame_rect());
    }

    /// Yan yana düşen pencereler: [a, b, axis, gap]
    _pairs(order, places) {
        const pairs = [];
        order.forEach((a, i) => order.forEach((b, j) => {
            for (const axis of ['x', 'y']) {
                const seam = i === j ? null : seamOf(places[i], places[j], axis);
                if (!seam || Math.abs(seam.gap - this._gap) > 2 || seam.share < 0.3)
                    continue;
                const real = seamOf(a.get_frame_rect(), b.get_frame_rect(), axis);
                if (real.gap >= 0 && real.gap <= 60)
                    pairs.push([a, b, axis, real.gap]);
            }
        }));
        return pairs;
    }

    /// Pencereleri düzenden önceki yerlerine, boylarına ve bağlarına döndürür.
    undo() {
        const before = this._before;
        if (!before)
            return;
        this._endFlow();
        this._forget();
        const windows = before.items.map(i => i.window);
        const shown = windows.filter(w => !w.minimized);
        this._move(shown, () => {
            for (const {window, rect, maximized} of before.items) {
                this._loosen(window);
                placeWindow(window, rect.x, rect.y, rect.width, rect.height);
                if (maximized) {
                    this._skipEffect(window);
                    window.maximize(maximized);
                }
            }
            return before.links.filter(([a, b]) => windows.includes(a) && windows.includes(b));
        }, windows);
    }

    /// Kayıtlı grubu yerleştirir. entries: [{window, rect, maximized}] alttan üste, links: [[a, b, axis]]
    /// first değilse süren açılışa yeni pencere katılmıştır: geri alınca ilk yerler geçerlidir.
    restore(entries, links, first) {
        this._endFlow();
        const windows = entries.map(e => e.window), workspace = global.workspace_manager.get_active_workspace();
        if (first) {
            this._forget();
            this._remember(windows);
        }
        this._bonds.rejoin(windows, this._bonds.links.filter(l => windows.includes(l.a) && windows.includes(l.b))
            .map(l => [l.a, l.b, l.axis, l.gap]));
        this._bonds.apply(() => {
            for (const window of windows) {
                if (!window.located_on_workspace(workspace))
                    window.change_workspace(workspace);
                if (window.minimized) {
                    this._skipEffect(window);
                    window.unminimize();
                }
                if (window.is_fullscreen())
                    window.unmake_fullscreen();
            }
        });
        this._move(windows, () => {
            for (const {window, rect, maximized} of entries) {
                this._loosen(window);
                placeWindow(window, rect.x, rect.y, rect.width, rect.height);
                if (maximized) {
                    this._skipEffect(window);
                    window.maximize(maximized);
                }
            }
            return links.map(([a, b, axis]) => [a, b, axis, seamOf(a.get_frame_rect(), b.get_frame_rect(), axis).gap])
                .filter(([,,, gap]) => gap >= 0 && gap <= 60);
        });
        this._bonds.apply(() => windows.forEach(w => w.raise()));
        if (first)
            windows.at(-1).activate(global.get_current_time());
        for (const item of this._before?.items ?? [])
            item.result = copy(item.window.get_frame_rect());
    }

    forget() {
        this._forget();
    }

    /// Art arda düzen denenirken ilk yerler korunur.
    _remember(windows) {
        const old = this._before;
        if (old && old.items.length === windows.length && old.items.every(({window, result}) =>
            windows.includes(window) && result && same(result, window.get_frame_rect())))
            return;
        this._forget();
        this._before = {
            links: this._bonds.links.filter(l => windows.includes(l.a) || windows.includes(l.b)).map(l => [l.a, l.b, l.axis, l.gap]),
            items: windows.map(window => ({
                window, rect: copy(window.get_frame_rect()), maximized: window.get_maximized(),
                goneId: window.connect('unmanaging', () => this._gone(window)),
            })),
        };
    }

    _gone(window) {
        const item = this._before?.items.find(i => i.window === window);
        if (!item)
            return;
        window.disconnect(item.goneId);
        this._before.items = this._before.items.filter(i => i !== item);
    }

    _forget() {
        this._before?.items.forEach(({window, goneId}) => window.disconnect(goneId));
        this._before = null;
    }

    _skipEffect(window) {
        const actor = window.get_compositor_private();
        if (actor)
            Main.wm.skipNextEffect(actor);
    }

    /// Büyütülmüş ya da Ubuntu'nun kenara yasladığı pencereyi serbest bırakır.
    _loosen(window) {
        if (isMaximized(window)) {
            this._skipEffect(window);
            window.unmaximize(Meta.MaximizeFlags.BOTH);
        }
        if (window.isTiled) {
            window.isTiled = false;
            window.tiledRect = window.untiledRect = null;
        }
    }

    // ---- Akış: görüntü esnemeden yeni yerine kayar, uygulama çizince yenisine döner

    /// change pencereleri yerleştirir ve kurulacak bağları döndürür.
    _move(shown, change, all = shown) {
        const skins = [];
        if (St.Settings.get().enable_animations) {
            for (const window of shown) {
                if (window.get_compositor_private()?.visible)
                    skins.push(new WindowSkin(window, this._bounds(window), () => this._flows.delete(window)));
            }
        }
        const before = new Set(this._bonds.links);
        let pairs = [];
        this._bonds.apply(() => (pairs = change()));
        this._bonds.rejoin(all, pairs);
        // Süren camlar pencerelerle birlikte kayar, yenileri sonunda uzar
        this._bonds.hold(all, this._bonds.links.filter(l => before.has(l)));
        for (const skin of skins)
            this._flow(skin);
        if (!skins.length) {
            this._endFlow();
            return;
        }
        this._timeline = new Clutter.Timeline({actor: Main.uiGroup, duration: 1000, repeat_count: -1});
        this._timeline.connect('new-frame', () => this._frame(this._timeline.get_delta() / 1000));
        this._timeline.start();
    }

    _bounds(window) {
        const m = Main.layoutManager.monitors[window.get_monitor()] ?? Main.layoutManager.primaryMonitor;
        const {width, height} = window.get_frame_rect();
        return {width: Math.max(m.width, width), height: Math.max(m.height, height)};
    }

    _flow(skin) {
        const {window, rect} = skin, to = window.get_frame_rect(), springs = {};
        for (const key of ['x', 'y', 'width', 'height']) {
            springs[key] = new Spring(rect[key], STIFFNESS, DAMPING);
            springs[key].target = to[key];
        }
        const flow = {skin, springs, drawn: false, left: FADE};
        this._flows.set(window, flow);
        skin.whenDrawn(() => {
            flow.drawn = true;
            skin.reveal(FADE);
        });
    }

    _frame(dt) {
        let done = true;
        for (const flow of this._flows.values()) {
            const {skin, springs: s} = flow, to = skin.window.get_frame_rect();
            for (const [key, spring] of Object.entries(s)) {
                spring.target = to[key];        // uygulama boyunu sonradan düzeltebilir
                spring.step(dt);
                done &&= spring.settled;
            }
            skin.setRect({x: s.x.value, y: s.y.value, width: s.width.value, height: s.height.value});
            if (flow.drawn)
                flow.left -= dt * 1000;
            done &&= flow.left <= 0;
        }
        if (done)
            this._endFlow(true);
        else
            this._bonds.syncGlass();
    }

    _endFlow(soft = false) {
        this._timeline?.stop();
        this._timeline = null;
        for (const {skin} of this._flows.values()) {
            if (soft)
                skin.lift();
            else
                skin.destroy();
        }
        this._flows.clear();
        this._bonds.hold([]);
    }
}
