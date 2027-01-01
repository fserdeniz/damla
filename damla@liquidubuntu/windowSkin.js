import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';

import {overlays, placeWindow, shownRects} from './bondGlass.js';

const QUIET = 35;           // uygulama çizmeyi bitirdi sayılan sessizlik (ms)
const PATIENCE = 380;       // yavaş uygulama en çok bu kadar beklenir (ms)
const LIFT = 130;           // kılıfın kalkması (ms)

const DECLARATIONS = new TextDecoder().decode(GLib.file_get_contents(
    Gio.File.new_for_uri(import.meta.url).get_parent().get_child('skin.glsl').get_path())[1]);
const CODE = 'cogl_color_out = skin(cogl_tex_coord_in[0].xy) * cogl_color_in.a;';

const SkinEffect = GObject.registerClass({
    GTypeName: `DamlaSkinEffect${Date.now()}`,
}, class SkinEffect extends Shell.GLSLEffect {
    _init(params) {
        super._init(params);
        this._locations = {};
        for (const name of ['size', 'shown', 'full'])
            this._locations[name] = this.get_uniform_location(name);
    }

    vfunc_build_pipeline() {
        this.add_glsl_snippet(Shell.SnippetHook.FRAGMENT, DECLARATIONS, CODE, true);
    }

    vfunc_paint_target(node, paintContext) {
        const [ok, width, height] = this.get_target_size();
        if (ok)
            this.set_uniform_float(this._locations.size, 2, [width, height]);
        super.vfunc_paint_target(node, paintContext);
    }

    set(name, width, height) {
        this.set_uniform_float(this._locations[name], 2, [width, height]);
        this.queue_repaint();
    }
});

/// Kılıfların gizlediği pencerelerin görüntüsü -> üstündeki kılıf sayısı. Bir hareket bitmeden
/// ötekisi başlarsa ikinci kılıf gelir; pencereyi ancak sonuncusu geri getirir.
const hidden = new Map();

function show(source, alive) {
    const left = hidden.get(source) - 1;
    if (left) {
        hidden.set(source, left);
        return;
    }
    hidden.delete(source);
    // O anki değer saklanmaz: pencere açılırken ya da başka kılıfın altındayken yanlış olur
    if (alive)
        source.opacity = 255;
}

/// Boyu değişen pencerenin yerine geçen görüntü. Uygulama yeni boyunu çizene kadar
/// eski hali, esnemeden, görünmeye devam eder.
export class WindowSkin {
    /// bounds: {width, height} hareket boyunca ulaşılacak en büyük boy
    constructor(window, bounds, onGone = null) {
        this.window = window;
        this._source = window.get_compositor_private();
        hidden.set(this._source, (hidden.get(this._source) ?? 0) + 1);
        this._bounds = bounds;
        this.actor = new Clutter.Actor();
        // Zemin (pencerenin arkasındaki bulanıklık) ile uygulamanın çizdiği ayrı durur:
        // zemin yeni boyu hemen kaplar, uygulamanın henüz çizmediği yer ancak ayrıyken belli olur.
        this._old = new Clutter.Actor({offscreen_redirect: Clutter.OffscreenRedirect.AUTOMATIC_FOR_OPACITY});
        this.actor.add_child(this._old);
        this._back = this._layer(new Clutter.Actor(), this._old);
        this._front = this._layer(new Clutter.Actor(), this._old);
        this.refresh();
        this.rect = window.get_frame_rect();
        overlays.add(this.actor);
        global.window_group.insert_child_above(this.actor, this._source);
        global.display.connectObject('restacked', () => this._restack(), this.actor);
        this._goneId = window.connect('unmanaging', () => {
            this.destroy();
            onGone?.(this);
        });
        this.setRect(this.rect);
    }

    _layer(child, parent = this.actor) {
        const actor = new Clutter.Actor({width: this._bounds.width, height: this._bounds.height, clip_to_allocation: true});
        const effect = new SkinEffect();
        actor.add_effect(effect);
        actor.add_child(child);
        parent.add_child(actor);
        return {actor, effect, child};
    }

    _restack() {
        if (this._source.get_parent() === global.window_group)
            global.window_group.set_child_above_sibling(this.actor, this._source);
    }

    /// Pencerenin şimdiki görüntüsünü alır.
    refresh() {
        const rect = this.window.get_frame_rect();
        const isSurface = c => c.constructor.name.includes('SurfaceActor');
        const children = this._source.get_children();
        const surfaces = children.filter(isSurface), others = children.filter(c => !isSurface(c) && c.visible);
        const split = surfaces.length > 0 && others.length > 0;
        this._source.opacity = 255;
        try {
            this._take(this._front, rect, split ? others : []);
            this._back.actor.visible = split;
            if (split)
                this._take(this._back, rect, surfaces);
        } catch (e) {
            logError(e, 'Damla: pencere görüntüsü alınamadı');
        }
        this._source.opacity = 0;
    }

    _take(layer, rect, hidden) {
        const before = hidden.map(c => c.opacity);
        hidden.forEach(c => (c.opacity = 0));
        try {
            layer.child.content = this._source.paint_to_content(rect);
            layer.child.set_size(rect.width, rect.height);
            layer.effect.set('full', rect.width, rect.height);
        } finally {
            hidden.forEach((c, i) => (c.opacity = before[i]));
        }
    }

    setRect({x, y, width, height}) {
        this.rect = {x, y, width, height};
        shownRects.set(this.window, this.rect);
        this.actor.set_position(Math.round(x), Math.round(y));
        this._follow();
        for (const layer of [this._back, this._front, this._live])
            layer?.effect.set('shown', width, height);
    }

    /// Yeni boy verildikten sonra uygulama çizince çağırır.
    whenDrawn(callback) {
        this._stopWaiting();
        const wait = ms => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
            this._stopWaiting();
            callback();
            return GLib.SOURCE_REMOVE;
        });
        this._waits = [wait(PATIENCE)];
        this._damageId = this._source.connect('damaged', () => {
            if (this._waits.length > 1)
                GLib.source_remove(this._waits.pop());
            this._waits.push(wait(QUIET));
        });
    }

    _stopWaiting() {
        const current = GLib.main_current_source()?.get_id();
        for (const id of this._waits ?? []) {
            if (id !== current)
                GLib.source_remove(id);
        }
        this._waits = [];
        if (this._damageId)
            this._source.disconnect(this._damageId);
        this._damageId = 0;
    }

    /// Tam ekrandan çıkan uygulama gölge payını sonradan değiştirir; canlı görüntü ona uyar.
    _follow() {
        if (!this._live)
            return;
        const frame = this.window.get_frame_rect(), buffer = this.window.get_buffer_rect();
        this._live.child.set_position(buffer.x - frame.x, buffer.y - frame.y);
        this._live.effect.set('full', frame.width, frame.height);
    }

    /// Eski görüntüden pencerenin canlı haline yumuşak geçiş
    reveal(duration) {
        this._live = this._layer(new Clutter.Clone({source: this._source}));
        this.actor.set_child_below_sibling(this._live.actor, this._old);
        this.setRect(this.rect);
        this._old.ease({opacity: 0, duration, mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD});
    }

    /// Pencereyi geri getirir; kılıf üstünde söner.
    lift() {
        if (this._destroyed || this._lifting)
            return;
        this._lifting = true;
        this._giveBack();
        this.actor.ease({
            opacity: 0, duration: LIFT, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onStopped: () => this.destroy(),
        });
    }

    _giveBack() {
        this._stopWaiting();
        if (this._given)
            return;
        this._given = true;
        shownRects.delete(this.window);
        show(this._source, this.window.get_compositor_private() === this._source);
    }

    destroy() {
        if (this._destroyed)
            return;
        this._destroyed = true;
        this._giveBack();
        this.window.disconnect(this._goneId);
        overlays.delete(this.actor);
        this.actor.destroy();
    }
}

/// Camı ya da kenarı sürüklerken: görüntü imleci izler, uygulamaya yeni boy ancak
/// bir öncekini çizince verilir.
export class LiveResize {
    /// host: {apply(callback), moved(window)}
    constructor(windows, bounds, host) {
        this._host = host;
        this._entries = new Map();
        this.least = new Map();     // pencere -> sığabildiği en küçük boy
        for (const window of windows) {
            const skin = new WindowSkin(window, bounds, () => this._entries.delete(window));
            this._entries.set(window, {skin, want: null, sent: null, waiting: false});
            // Kılıfın altında en küçük boyu öğren
            const {x, y, width, height} = window.get_frame_rect();
            host.apply(() => {
                const least = placeWindow(window, x, y, 1, 1);
                this.least.set(window, {width: least.width, height: least.height});
                placeWindow(window, x, y, width, height);
            });
        }
    }

    has(window) {
        return this._entries.has(window);
    }

    place(window, rect) {
        const entry = this._entries.get(window);
        if (!entry)
            return;
        entry.want = rect;
        entry.skin.setRect(rect);
        this._host.moved(window);
        if (!entry.waiting)
            this._send(entry);
    }

    _send(entry) {
        const {skin, want} = entry;
        if (!want || want === entry.sent)
            return false;
        entry.sent = want;
        entry.waiting = true;
        this._host.apply(() => placeWindow(skin.window, want.x, want.y, want.width, want.height));
        skin.whenDrawn(() => {
            entry.waiting = false;
            skin.refresh();
            if (!this._send(entry) && this._finished)
                this._lift(entry);
        });
        return true;
    }

    _lift({skin}) {
        this._entries.delete(skin.window);
        skin.lift();
        this._host.moved(skin.window);
    }

    /// Son boyları hemen verir; kılıflar uygulamalar çizince kalkar.
    finish() {
        this._finished = true;
        for (const entry of [...this._entries.values()]) {
            if (!this._send(entry) && !entry.waiting)
                this._lift(entry);
        }
    }

    destroy() {
        for (const {skin} of this._entries.values())
            skin.destroy();
        this._entries.clear();
    }
}
