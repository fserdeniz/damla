import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {LAYOUTS} from './arrange.js';
import {BondGlass, seamOf, shownRect} from './bondGlass.js';
import {layoutIcon} from './layoutIcon.js';
import {read, windowGap} from './settings.js';
import {LiveResize} from './windowSkin.js';

const NEAR = 18;            // aralıktan bu kadar fazlası birleşmeye aday (px)
const LET_GO = 34;          // hazırken vazgeçmek için aralıktan uzaklaşma (px)
const OVER = -24;           // pencerelerin en çok üst üste binmesi (px)
const SHARE = 0.35;         // karşılıklı gelmesi gereken en küçük kenar oranı
const ALIGN = 26;           // kenarlar bu kadar yakınsa hizalanır (px)
const TICK = 40;
const SLOW = 14;            // bekleme süresince bundan az oynayan imleç yavaşlamış sayılır (px)
const DWELL = 200;          // yavaşlamış sayılmak için (ms)
const SCREEN_EDGE = 18;     // Ubuntu'nun ekran kenarına yaslamasına karışma (px)
const SETTLE = 180;         // elle olmayan değişiklikten sonra denetleme (ms)
const HOVER_DWELL = 110;    // camın üstünde: ayırma düğmesi belirsin (ms)
const BUTTON = 34;
const ICONS = {cut: 'edit-cut-symbolic', save: 'bookmark-new-symbolic'};
const DRAG_TICK = 16;
const CLICK = 4;            // bundan az oynayan basış sürükleme sayılmaz (px)

const MOVES = [Meta.GrabOp.MOVING, Meta.GrabOp.MOVING_UNCONSTRAINED, Meta.GrabOp.KEYBOARD_MOVING];
const OPPOSITE = {l: 'r', r: 'l', t: 'b', b: 't'};

// Ekran kilitlenince eklenti kapanır; açılınca birleşmeler geri gelsin
let remembered = [];

const edges = r => ({l: r.x, r: r.x + r.width, t: r.y, b: r.y + r.height});
const copy = r => ({x: r.x, y: r.y, width: r.width, height: r.height});
const ends = axis => axis === 'x' ? ['r', 'l'] : ['b', 't'];
const isFull = w => w.maximized_horizontally || w.maximized_vertically || w.is_fullscreen();
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width &&
    a.y < b.y + b.height && b.y < a.y + a.height;

/// Yan yana getirilen pencereleri camla birleştirir: birlikte taşınır, ortak kenarları
/// birlikte boyutlanır, birlikte küçülür ve öne gelirler.
export class Bonds {
    /// host: {isAway(window), arrange(kind, windows), save(windows, [x, y])}
    /// isAway: dosya sürüklerken imlecin altına getirilen pencere
    constructor(host) {
        this._host = host;
        this._links = [];           // {a, b, axis, glass, gap}
        this._windows = new Map();  // pencere -> {ids, verifyId}
        this._leaving = new Set();
        this._applying = 0;
        this._held = new Set();     // yerine akan pencereler; yeni camları bekler
        this._kept = new Set();     // akarken de görünen bağlar
        this._live = null;          // süren boyutlandırma (LiveResize)
        this._grab = null;

        global.display.connectObject(
            'grab-op-begin', (_d, window, op) => this._grabBegin(window, op),
            'grab-op-end', (_d, window) => this._grabEnd(window),
            'restacked', () => this._restacked(),
            'notify::focus-window', () => this.raise(global.display.focus_window), this);
        global.workspace_manager.connectObject('active-workspace-changed', () => this._refresh(), this);
        Main.overview.connectObject('showing', () => this._refresh(), 'hidden', () => this._refresh(), this);

        // Ortadaki makas ve düzenler; cam kabarcığın üstünde durur
        this._button = new St.BoxLayout({reactive: true, track_hover: true, visible: false});
        this._handles = new Map();  // bağ -> şerit
        Main.uiGroup.insert_child_below(this._button, Main.layoutManager.panelBox);
        Main.layoutManager.trackChrome(this._button, {affectsInputRegion: true});
        this._button.connect('notify::hover', () => this._button.hover ? this._keepHover() : this._unhover());
        this._button.connect('button-press-event', (_a, event) => this._press(this._hovered, event));
        this._restore();
    }

    destroy() {
        remembered = this._links.map(({a, b, axis, gap}) => [a.get_id(), b.get_id(), axis, gap]);
        global.display.disconnectObject(this);
        global.workspace_manager.disconnectObject(this);
        Main.overview.disconnectObject(this);
        this._endDrag();
        this._live?.destroy();
        this._live = null;
        this._stopTick();
        this._cancelHover();
        this._preview?.glass.destroy();
        this._preview = null;
        for (const link of [...this._links])
            this._cut(link, false);
        for (const glass of [...this._leaving])
            glass.destroy();
        for (const window of [...this._windows.keys()])
            this._unwatch(window);
        Main.layoutManager.untrackChrome(this._button);
        this._button.destroy();
    }

    /// Kullanıcı şu anda bir pencereyi ya da camı sürüklüyor mu
    get grabbed() {
        return !!this._grab || !!this._drag;
    }

    get links() {
        return this._links;
    }

    _restore() {
        const windows = new Map(global.get_window_actors().map(({metaWindow: w}) => [w.get_id(), w]));
        for (const [a, b, axis, gap] of remembered) {
            if (windows.has(a) && windows.has(b))
                this._link(windows.get(a), windows.get(b), axis, gap);
        }
        remembered = [];
        for (const window of this._windows.keys())
            this._verifySoon(window);
    }

    // ---- Bağlar ----

    _linksOf(window) {
        return this._links.filter(l => l.a === window || l.b === window);
    }

    /// Verilen pencereyle birleşik bütün pencereler, kendisi dahil
    group(window) {
        const found = new Set([window]);
        for (const w of found) {
            for (const {a, b} of this._linksOf(w))
                found.add(a).add(b);
        }
        return [...found];
    }

    /// gap: korunacak aralık; satır satır boyutlanan pencerenin yanında ayardan geniş olabilir
    _link(a, b, axis, gap = windowGap(), glass = null) {
        const old = this._links.find(l => l.a === a && l.b === b || l.a === b && l.b === a);
        if (old) {
            old.gap = gap;
            glass?.leave();
            return null;
        }
        glass ??= new BondGlass(a, b, axis, g => this._leaving.delete(g));
        const link = {a, b, axis, glass, gap};
        this._links.push(link);
        for (const window of [a, b])
            this._watch(window);
        this._addHandle(link);
        glass.join();
        this._refresh();
        return link;
    }

    _cut(link, animate = true) {
        this._links = this._links.filter(l => l !== link);
        if (this._hovered === link || this._hoverNext === link)
            this._cancelHover();
        if (this._drag?.link === link)
            this._endDrag();
        const handle = this._handles.get(link);
        this._handles.delete(link);
        Main.layoutManager.untrackChrome(handle);
        handle.destroy();
        if (animate) {
            this._leaving.add(link.glass);
            link.glass.leave();
        } else {
            link.glass.destroy();
        }
        for (const window of [link.a, link.b]) {
            if (!this._linksOf(window).length)
                this._unwatch(window);
        }
    }

    _watch(window) {
        if (this._windows.has(window))
            return;
        this._windows.set(window, {verifyId: 0, ids: [
            window.connect('position-changed', () => this._changed(window)),
            window.connect('size-changed', () => this._changed(window)),
            window.connect('notify::minimized', () => this._minimized(window)),
            window.connect('notify::maximized-horizontally', () => this._refresh()),
            window.connect('notify::fullscreen', () => this._refresh()),
            window.connect('workspace-changed', () => this._workspaceChanged(window)),
            window.connect('unmanaging', () => this._gone(window)),
        ]});
    }

    _unwatch(window) {
        const entry = this._windows.get(window);
        if (!entry)
            return;
        this._windows.delete(window);
        if (entry.verifyId)
            GLib.source_remove(entry.verifyId);
        entry.ids.forEach(id => window.disconnect(id));
    }

    _gone(window) {
        if (this._grab?.window === window) {
            this._grab = null;
            this._endLive();
        }
        for (const link of this._linksOf(window)) {
            link.glass.freeze();
            this._cut(link);
        }
    }

    /// Pencerelerin bağlarını verilen [a, b, axis, gap] ile değiştirir; süren çiftlerin camı korunur.
    rejoin(windows, pairs) {
        const wanted = l => pairs.some(([a, b, axis]) => l.a === a && l.b === b && l.axis === axis);
        for (const link of this._links.filter(l => (windows.includes(l.a) || windows.includes(l.b)) && !wanted(l))) {
            link.glass.freeze();
            this._cut(link);
        }
        for (const [a, b, axis, gap] of pairs)
            this._link(a, b, axis, gap);
        this._restacked();
    }

    /// Verilen pencereler yerlerine akarken camları gizler, kept dışında; boş liste bitirir.
    hold(windows, kept = []) {
        this._held = new Set(windows);
        this._kept = new Set(kept);
        this._refresh();
        if (!windows.length) {
            for (const window of this._windows.keys())
                this._verifySoon(window);
        }
    }

    syncGlass() {
        for (const link of this._links)
            this._sync(link);
    }

    // ---- Değişiklikler ----

    apply(callback) {
        this._applying++;
        try {
            callback();
        } finally {
            this._applying--;
        }
    }

    _changed(window) {
        const grab = this._grab;
        if (!this._applying && grab?.window === window && grab.start.size > 1) {
            if (grab.moving)
                this._follow();
            else
                this._resized();
        }
        for (const link of this._linksOf(window))
            this._sync(link);
        if (!this._applying && !grab && !this._drag)
            this._verifySoon(window);
    }

    _sync(link) {
        link.glass.sync();
        this._placeHandle(link);
    }

    /// Uygulama kendini taşıdıysa ya da boyutlandırdıysa: hâlâ yan yanaysalar
    /// aralık düzeltilir, değillerse bağ kopar.
    _verifySoon(window) {
        const entry = this._windows.get(window);
        if (!entry)
            return;
        if (entry.verifyId)
            GLib.source_remove(entry.verifyId);
        entry.verifyId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE, () => {
            entry.verifyId = 0;
            this._verify(window);
            return GLib.SOURCE_REMOVE;
        });
    }

    _verify(window) {
        if (this._grab || this._drag || this._held.size || this._host.isAway(window))
            return;
        let uneven = false;
        for (const link of this._linksOf(window)) {
            const {a, b, axis} = link;
            if (isFull(a) || isFull(b) || a.minimized || b.minimized || this._host.isAway(a) || this._host.isAway(b))
                continue;
            const seam = seamOf(a.get_frame_rect(), b.get_frame_rect(), axis);
            if (window.isTiled || seam.gap < -60 || seam.gap > 80 || seam.share < 0.15)
                this._cut(link);
            else
                uneven ||= Math.abs(seam.gap - link.gap) > 2;
        }
        if (uneven)
            this._seat(window);
        this._refresh();
    }

    /// Komşuları kökten başlayarak aralarındaki açıklık korunacak şekilde yerleştirir.
    _seat(root) {
        // Izgara gibi kapalı düzende birini itmek ötekini bozar; cam açıklığa uyar
        const group = this.group(root);
        if (this._links.filter(l => group.includes(l.a)).length >= group.length)
            return;
        this.apply(() => {
            const placed = new Set([root]);
            for (const window of placed) {
                for (const {a, b, axis, gap} of this._linksOf(window)) {
                    const other = a === window ? b : a;
                    if (placed.has(other))
                        continue;
                    placed.add(other);
                    if (isFull(other) || isFull(window))
                        continue;
                    const off = (gap - seamOf(a.get_frame_rect(), b.get_frame_rect(), axis).gap) * (other === b ? 1 : -1);
                    if (!off)
                        continue;
                    const {x, y} = other.get_frame_rect();
                    other.move_frame(true, x + (axis === 'x' ? off : 0), y + (axis === 'y' ? off : 0));
                }
            }
        });
    }

    _minimized(window) {
        if (!this._applying) {
            this.apply(() => {
                for (const other of this.group(window)) {
                    if (other === window || other.minimized === window.minimized)
                        continue;
                    if (window.minimized)
                        other.minimize();
                    else
                        other.unminimize();
                }
            });
        }
        // Küçükken aralık ayarı değişmiş olabilir
        if (!window.minimized)
            this._verifySoon(window);
        this._refresh();
    }

    _workspaceChanged(window) {
        const workspace = window.get_workspace();
        if (!this._applying && workspace && !window.is_on_all_workspaces()) {
            this.apply(() => {
                for (const other of this.group(window)) {
                    if (other.get_workspace() !== workspace)
                        other.change_workspace(workspace);
                }
            });
        }
        this._refresh();
    }

    /// Biri öne gelince ötekiler de hemen arkasından gelir.
    raise(window) {
        if (!window || !this._windows.has(window) || this._applying)
            return;
        const group = this.group(window);
        const stack = global.display.sort_windows_by_stacking(
            global.get_window_actors().map(a => a.metaWindow).filter(w => !w.is_override_redirect() && !w.minimized &&
                w.get_layer() === window.get_layer() && w.showing_on_its_workspace()));
        if (stack.slice(-group.length).every(w => group.includes(w)))
            return;
        this.apply(() => {
            for (const other of stack.filter(w => group.includes(w) && w !== window))
                other.raise();
            window.raise();
        });
    }

    // ---- Görünürlük ----

    _visible(link) {
        const {a, b} = link, waits = !this._kept.has(link);
        return !Main.overview.visible && [a, b].every(w =>
            !w.minimized && !isFull(w) && w.showing_on_its_workspace() && !this._host.isAway(w) && !(waits && this._held.has(w)) &&
            w.get_compositor_private()?.visible);
    }

    _refresh() {
        for (const link of this._links) {
            link.glass.setShown(this._visible(link));
            this._placeHandle(link);
        }
    }

    _restacked() {
        this._preview?.glass.restack();
        for (const glass of this._leaving)
            glass.restack();
        for (const link of this._links) {
            link.glass.setShown(this._visible(link));
            link.glass.restack();
            this._placeHandle(link);
        }
    }

    // ---- Pencere sürükleme ----

    _grabBegin(window, op) {
        this._endGrab();
        if (!window || window.get_window_type() !== Meta.WindowType.NORMAL || window.is_override_redirect())
            return;
        const moving = MOVES.includes(op);
        const group = this.group(window);
        this._grab = {
            window, moving, edges: {},
            start: new Map(isFull(window) ? [] : group.filter(w => !isFull(w)).map(w => [w, copy(shownRect(w))])),
        };
        if (moving && op !== Meta.GrabOp.KEYBOARD_MOVING && read('join-windows')) {
            this._trail = [];
            this._tickId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, TICK, () => this._tick());
        }
    }

    _stopTick() {
        if (this._tickId)
            GLib.source_remove(this._tickId);
        this._tickId = 0;
    }

    _endGrab() {
        this._stopTick();
        this._grab = null;
        this._dropPreview();
    }

    _grabEnd(window) {
        const grab = this._grab;
        if (!grab || grab.window !== window)
            return;
        const preview = this._preview;
        const near = preview && this._candidate(window, preview);
        this._preview = null;
        this._endGrab();
        if (near)
            this._join(window, near, preview.glass);
        else
            this._leave(preview?.glass);
        // Komşusu bu sırada kapanmış olabilir; kılıflar her durumda kalkar
        if (!grab.moving)
            this._endLive();
        if (!this._windows.has(window))
            return;
        if (!near && grab.moving)
            this._pullBack(grab);
        else if (!grab.moving)
            this._seat(window);
        this._verifySoon(window);
    }

    /// Birlikte taşınırken biri ekran sınırına takıldıysa hepsi onun gidebildiği kadar gider.
    _pullBack({start}) {
        const moved = [...start].filter(([w]) => this._windows.has(w)).map(([window, from]) => {
            const {x, y} = window.get_frame_rect();
            return {window, from, dx: x - from.x, dy: y - from.y};
        });
        const least = key => moved.reduce((a, m) => Math.abs(m[key]) < Math.abs(a) ? m[key] : a, Infinity);
        const dx = least('dx'), dy = least('dy');
        if (moved.every(m => m.dx === dx && m.dy === dy))
            return;
        this.apply(() => moved.forEach(({window, from}) => window.move_frame(true, from.x + dx, from.y + dy)));
    }

    _follow() {
        const {window, start} = this._grab;
        const from = start.get(window), now = shownRect(window);
        // Ubuntu'nun yaslama eklentisi tutunca boyutu geri veriyor; yalnızca konum izlenir
        const dx = now.x - from.x, dy = now.y - from.y;
        this.apply(() => {
            for (const [other, r] of start) {
                if (other !== window && this._windows.has(other))
                    other.move_frame(true, r.x + dx, r.y + dy);
            }
        });
    }

    // ---- Birlikte boyutlanma ----

    /// Bir kenar oynayınca onunla birlikte oynayacak kenarlar: [pencere, kenar]
    _movingEdges(window, edge, start) {
        const found = new Map([[`${window.get_id()}${edge}`, [window, edge]]]);
        const add = (w, e) => start.has(w) && found.set(`${w.get_id()}${e}`, [w, e]);
        for (const [w, e] of found.values()) {
            for (const {a, b, axis} of this._linksOf(w)) {
                const other = a === w ? b : a;
                const [near, far] = ends(axis);
                // Ortak kenar
                if (e === (a === w ? near : far))
                    add(other, OPPOSITE[e]);
                // Aynı hizadaki dış kenar
                else if (e !== near && e !== far && start.has(other) &&
                    Math.abs(edges(start.get(w))[e] - edges(start.get(other))[e]) <= 3)
                    add(other, e);
            }
        }
        return [...found.values()];
    }

    /// Boyu değişecek pencerelerin yerine kılıflarını koyar.
    _beginLive(windows) {
        this._live?.destroy();
        const {width, height} = global.stage;
        this._live = new LiveResize(windows.filter(w => this._windows.has(w)), {width, height}, {
            apply: callback => this.apply(callback),
            moved: window => this._linksOf(window).forEach(l => this._sync(l)),
        });
    }

    _endLive() {
        this._live?.finish();
        this._live = null;
    }

    /// Kenarları verilen kadar oynatır; küçülemeyen pencere yüzünden eksik kalan yolu döndürür.
    /// dry: yalnızca hesapla
    _moveEdges(start, deltas, dry = false) {
        const wanted = new Map();
        for (const [w, e, by] of deltas) {
            if (!this._live.has(w))
                continue;
            if (!wanted.has(w))
                wanted.set(w, {...edges(start.get(w)), pulled: new Set()});
            wanted.get(w)[e] += by;
            wanted.get(w).pulled.add(e);
        }
        let short = 0;
        for (const [w, e] of wanted) {
            const least = this._live.least.get(w);
            const width = Math.max(e.r - e.l, least.width), height = Math.max(e.b - e.t, least.height);
            short = Math.max(short, width - (e.r - e.l), height - (e.b - e.t));
            // Ortak kenar yerini korur, fazlalık dışarı taşar
            if (!dry) {
                this._live.place(w, {
                    x: e.pulled.has('r') && !e.pulled.has('l') ? e.r - width : e.l,
                    y: e.pulled.has('b') && !e.pulled.has('t') ? e.b - height : e.t, width, height,
                });
            }
        }
        return short;
    }

    _resized() {
        const {window, start, edges: known} = this._grab;
        const from = edges(start.get(window)), now = edges(window.get_frame_rect());
        const deltas = [];
        for (const e of 'lrtb') {
            const by = now[e] - from[e];
            if (!by && !known[e])
                continue;
            known[e] ??= this._movingEdges(window, e, start);
            for (const [w, side] of known[e])
                deltas.push([w, side, by]);
        }
        const followers = deltas.filter(([w]) => w !== window);
        if (!followers.length)
            return;
        // Yeni bir kenar oynamaya başladıysa onun komşuları da katılır
        if (!this._live || followers.some(([w]) => this._windows.has(w) && !this._live.has(w)))
            this._beginLive([...new Set(followers.map(([w]) => w))]);
        this._moveEdges(start, followers);
    }

    // ---- Yanaştırıp birleştirme ----

    _tick() {
        const grab = this._grab;
        const [x, y] = global.get_pointer();
        this._trail.push([x, y]);
        if (this._trail.length > DWELL / TICK + 1)
            this._trail.shift();
        const slow = this._trail.length > DWELL / TICK &&
            this._trail.every(([px, py]) => Math.hypot(px - x, py - y) < SLOW);

        const found = this._candidate(grab.window, this._preview);
        if (this._preview && (found?.other !== this._preview.other || found?.axis !== this._preview.axis))
            this._dropPreview();
        if (found && !this._preview && slow) {
            const glass = new BondGlass(found.a, found.b, found.axis, g => this._leaving.delete(g));
            this._preview = {...found, glass};
            glass.hint();
        } else {
            this._preview?.glass.sync();
        }
        return GLib.SOURCE_CONTINUE;
    }

    _leave(glass) {
        if (!glass)
            return;
        this._leaving.add(glass);
        glass.leave();
    }

    _dropPreview() {
        const preview = this._preview;
        this._preview = null;
        this._leave(preview?.glass);
    }

    _joinable(window) {
        return window.get_window_type() === Meta.WindowType.NORMAL && !window.is_override_redirect() &&
            !window.skip_taskbar && !window.minimized && !isFull(window) && !window.isTiled &&
            window.allows_move() && window.showing_on_its_workspace();
    }

    /// Sürüklenen pencerenin yanaştığı en yakın pencere: {other, a, b, axis, gap}
    _candidate(window, current = null) {
        if (isFull(window) || Main.overview.visible)
            return null;
        // Ekran kenarında Ubuntu'nun yaslaması geçerli
        const [px, py] = global.get_pointer();
        const area = Main.layoutManager.getWorkAreaForMonitor(global.display.get_current_monitor());
        if (px < area.x + SCREEN_EDGE || px >= area.x + area.width - SCREEN_EDGE || py < area.y + SCREEN_EDGE)
            return null;
        const group = this.group(window), mine = shownRect(window), wanted = windowGap();
        let best = null;
        for (const {metaWindow: other} of global.get_window_actors()) {
            if (group.includes(other) || !this._joinable(other))
                continue;
            const theirs = other.get_frame_rect();
            for (const axis of ['x', 'y']) {
                for (const [a, b, ra, rb] of [[window, other, mine, theirs], [other, window, theirs, mine]]) {
                    const {gap, share, start, from, length} = seamOf(ra, rb, axis);
                    const same = current?.other === other && current.axis === axis && current.a === a;
                    if (share < SHARE || gap < OVER * (same ? 1.5 : 1) || gap > wanted + (same ? LET_GO : NEAR))
                        continue;
                    const score = Math.abs(gap - wanted) - (same ? 30 : 0);
                    if (best && best.score <= score)
                        continue;
                    // Yanaşılan kenar başka pencerenin altında kalmasın
                    const edge = (a === other ? start - 6 : start + gap + 6), middle = from + length / 2;
                    const point = axis === 'x' ? [edge, middle] : [middle, edge];
                    if (this._topAt(...point, group) === other)
                        best = {other, a, b, axis, gap, score};
                }
            }
        }
        return best;
    }

    _topAt(x, y, except) {
        const windows = global.get_window_actors().map(a => a.metaWindow).filter(w =>
            !except.includes(w) && !w.is_override_redirect() && !w.minimized && w.showing_on_its_workspace());
        return global.display.sort_windows_by_stacking(windows).reverse().find(w => {
            const r = w.get_frame_rect();
            return x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;
        }) ?? null;
    }

    _join(window, {other, a, b, axis}, glass) {
        const group = this.group(window), theirs = this.group(other);
        const seam = seamOf(a.get_frame_rect(), b.get_frame_rect(), axis);
        const wanted = windowGap(), main = (wanted - seam.gap) * (window === b ? 1 : -1);
        const across = axis === 'x' ? 'y' : 'x';
        const off = other.get_frame_rect()[across] - window.get_frame_rect()[across];
        const side = Math.abs(off) <= ALIGN ? off : 0;
        const [dx, dy] = axis === 'x' ? [main, side] : [side, main];
        this.apply(() => group.forEach(w => this._glide(w, dx, dy)));
        this._link(a, b, axis, wanted, glass);
        // Yeni yerinde başka komşulara da değiyorsa onlarla da birleşir
        for (const mine of group) {
            for (const their of theirs) {
                for (const along of ['x', 'y']) {
                    for (const [p, q] of [[mine, their], [their, mine]]) {
                        const s = seamOf(p.get_frame_rect(), q.get_frame_rect(), along);
                        if (Math.abs(s.gap - wanted) <= 3 && s.share >= SHARE)
                            this._link(p, q, along);
                    }
                }
            }
        }
        this.raise(window);
        this._restacked();
    }

    _glide(window, dx, dy) {
        const {x, y} = window.get_frame_rect();
        window.move_frame(true, x + dx, y + dy);
        const actor = window.get_compositor_private();
        if (!actor || !St.Settings.get().enable_animations)
            return;
        actor.translation_x = -dx;
        actor.translation_y = -dy;
        actor.ease({translation_x: 0, translation_y: 0, duration: 200, mode: Clutter.AnimationMode.EASE_OUT_CUBIC});
    }

    // ---- Camın kendisi: sürükleyince pay değişir, ortasına basınca ayrılır ----

    _addHandle(link) {
        const handle = new St.Widget({reactive: true, visible: false});
        handle.connect('enter-event', () => this._hover(link));
        handle.connect('leave-event', () => this._unhover());
        handle.connect('button-press-event', (_a, event) => this._press(link, event));
        Main.uiGroup.insert_child_below(handle, this._button);
        Main.layoutManager.trackChrome(handle, {affectsInputRegion: true});
        this._handles.set(link, handle);
    }

    _placeHandle(link) {
        const handle = this._handles.get(link);
        const {seam} = link.glass;
        if (!handle || !seam)
            return;
        const shown = this._visible(link) && !this._held.size && seam.gap > 2 && seam.length > 20 && !this._covered(link);
        handle.visible = shown;
        if (link.axis === 'x') {
            handle.set_position(Math.round(seam.start), Math.round(seam.from));
            handle.set_size(Math.max(1, Math.round(seam.gap)), Math.max(1, Math.round(seam.length)));
        } else {
            handle.set_position(Math.round(seam.from), Math.round(seam.start));
            handle.set_size(Math.max(1, Math.round(seam.length)), Math.max(1, Math.round(seam.gap)));
        }
        if (this._hovered === link) {
            if (shown)
                this._placeButton();
            else
                this._cancelHover();
        }
    }

    /// Camın üstüne başka bir pencere geldi mi?
    _covered(link) {
        const {start, gap, from, length} = link.glass.seam;
        const box = link.axis === 'x' ? {x: start, y: from, width: gap, height: length}
            : {x: from, y: start, width: length, height: gap};
        const order = global.window_group.get_children();
        return order.slice(order.indexOf(link.glass.actor) + 1).some(actor => {
            const window = actor.visible && actor.metaWindow;
            return window && window !== link.a && window !== link.b && overlaps(window.get_frame_rect(), box);
        });
    }

    _placeButton() {
        const {seam} = this._hovered.glass;
        const main = seam.start + seam.gap / 2 - BUTTON / 2, cross = seam.from + (seam.length - this._buttonLength) / 2 + this._buttonShift;
        this._button.set_position(...(this._hovered.axis === 'x' ? [main, cross] : [cross, main]).map(Math.round));
    }

    /// Cam yeterince uzunsa makasın iki yanında düzenler, sonda grubu kaydetme
    _fillButton(link) {
        const n = this.group(link.a).length;
        const kinds = link.glass.seam.length >= BUTTON * (LAYOUTS.length + 4) ? LAYOUTS : [];
        const half = kinds.length / 2;
        const actions = [...kinds.slice(0, half), 'cut', ...kinds.slice(half), ...kinds.length ? ['save'] : []];
        this._button.destroy_all_children();
        this._button.vertical = link.axis === 'x';
        for (const action of actions) {
            const cell = new St.Bin({
                style_class: 'damla-bond-cell', reactive: true, track_hover: true, width: BUTTON, height: BUTTON,
                child: ICONS[action] ? new St.Icon({icon_name: ICONS[action], icon_size: 15}) : layoutIcon(action, n),
            });
            cell.action = action;
            this._button.add_child(cell);
        }
        this._buttonLength = BUTTON * actions.length;
        // Makas hep camın ortasında, imlecin altında kalır
        this._buttonShift = BUTTON * ((actions.length - 1) / 2 - actions.indexOf('cut'));
        this._button.set_size(...(link.axis === 'x' ? [BUTTON, this._buttonLength] : [this._buttonLength, BUTTON]));
    }

    /// İmlecin altındaki düğme
    _cellAt(x, y) {
        return this._button.visible && this._button.get_children().find(c =>
            x >= this._button.x + c.x && x < this._button.x + c.x + c.width &&
            y >= this._button.y + c.y && y < this._button.y + c.y + c.height) || null;
    }

    _hover(link) {
        this._keepHover();
        if (this._drag)
            return;
        global.display.set_cursor(link.axis === 'x' ? Meta.Cursor.EAST_RESIZE : Meta.Cursor.SOUTH_RESIZE);
        if (this._hovered === link)
            return;
        this._cancelHover(true);
        this._hoverNext = link;
        this._hoverId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOVER_DWELL, () => {
            this._hoverId = 0;
            this._hoverNext = null;
            this._hovered = link;
            this._fillButton(link);
            link.glass.setHover(this._buttonLength, this._buttonShift);
            this._placeButton();
            this._button.opacity = 0;
            this._button.show();
            this._button.ease({opacity: 255, duration: 160, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
            return GLib.SOURCE_REMOVE;
        });
    }

    _keepHover() {
        if (this._unhoverId)
            GLib.source_remove(this._unhoverId);
        this._unhoverId = 0;
        if (this._hovered && this._cellAt(...global.get_pointer()))
            global.display.set_cursor(Meta.Cursor.POINTING_HAND);
    }

    _unhover() {
        if (this._drag)
            return;
        global.display.set_cursor(Meta.Cursor.DEFAULT);
        this._keepHover();
        this._unhoverId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 90, () => {
            this._unhoverId = 0;
            if (!this._cellAt(...global.get_pointer()))
                this._cancelHover();
            return GLib.SOURCE_REMOVE;
        });
    }

    _cancelHover(keepCursor = false) {
        for (const id of ['_hoverId', '_unhoverId']) {
            if (this[id])
                GLib.source_remove(this[id]);
            this[id] = 0;
        }
        const link = this._hovered;
        this._hovered = this._hoverNext = null;
        this._button.hide();
        link?.glass.setHover(0);
        if (!keepCursor && link)
            global.display.set_cursor(Meta.Cursor.DEFAULT);
    }

    _press(link, event) {
        if (!link || event.get_button() !== Clutter.BUTTON_PRIMARY)
            return Clutter.EVENT_PROPAGATE;
        // Kabuk meşgulken olay geç gelir; imleç o sırada uzaklaşmış olabilir
        const [x, y] = event.get_coords();
        const start = new Map(this.group(link.a).filter(w => !isFull(w)).map(w => [w, copy(w.get_frame_rect())]));
        const cell = this._cellAt(x, y);
        this._drag = {
            link, x, y, start, cell, moved: false,
            edges: this._movingEdges(link.a, ends(link.axis)[0], start), grab: global.stage.grab(cell ? this._button : this._handles.get(link)),
        };
        // Pencereler kayarken fare olayları kabuğa gelmeyebiliyor; imleç okunur
        this._drag.pollId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DRAG_TICK, () => this._dragTick());
        return Clutter.EVENT_STOP;
    }

    _dragTick() {
        const drag = this._drag;
        const [x, y, mods] = global.get_pointer();
        const by = drag.link.axis === 'x' ? x - drag.x : y - drag.y;
        if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) >= CLICK) {
            drag.moved = true;
            this._cancelHover(true);
            this._beginLive([...new Set(drag.edges.map(([w]) => w))]);
        }
        if (drag.moved && by !== drag.by) {
            drag.by = by;
            this._slide(drag);
        }
        if (mods & Clutter.ModifierType.BUTTON1_MASK)
            return GLib.SOURCE_CONTINUE;
        drag.pollId = 0;
        this._release();
        return GLib.SOURCE_REMOVE;
    }

    _slide(drag) {
        const along = by => drag.edges.map(([w, e]) => [w, e, by]);
        // Bir pencere daha fazla küçülemiyorsa cam orada durur
        const short = this._moveEdges(drag.start, along(drag.by), true);
        this._moveEdges(drag.start, along(Math.sign(drag.by) * Math.max(0, Math.abs(drag.by) - short)));
    }

    _release() {
        const drag = this._drag;
        this._endDrag();
        if (drag.moved) {
            this._verifySoon(drag.link.a);
        } else if (drag.cell && this._links.includes(drag.link) && this._cellAt(...global.get_pointer()) === drag.cell) {
            const {action} = drag.cell;
            this._cancelHover();
            if (action === 'cut')
                this._cut(drag.link);
            else if (action === 'save')
                this._host.save(this.group(drag.link.a), [drag.x, drag.y]);
            else
                this._host.arrange(action, this.group(drag.link.a));
        }
        global.display.set_cursor(Meta.Cursor.DEFAULT);
    }

    _endDrag() {
        const drag = this._drag;
        this._drag = null;
        if (drag?.pollId)
            GLib.source_remove(drag.pollId);
        drag?.grab.dismiss();
        if (drag)
            this._endLive();
    }
}
