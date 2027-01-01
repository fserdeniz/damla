import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';

import {clamp01} from './drops.js';
import {Spring} from './spring.js';

const MARGIN = 44;          // bulanıklık ve gölge payı (px)
const BULGE = 17;           // üstüne gelince beliren kabarcığın yarıçapı (px)
const HINT = 11;            // birleşmeye hazırken beliren damlanın yarıçapı (px)
const SHIFT = 2;            // Clutter efekt dokusunu aktörün 2 px solundan ve üstünden başlatır
const HINT_LENGTH = 0.22;   // birleşmeye hazırken şeridin boyu (oran)

const DECLARATIONS = new TextDecoder().decode(GLib.file_get_contents(
    Gio.File.new_for_uri(import.meta.url).get_parent().get_child('bond.glsl').get_path())[1]);
const CODE = 'cogl_color_out = bond(cogl_tex_coord_in[0].xy * size) * opacity;';
const UNIFORMS = {size: 2, first: 4, second: 4, slab: 4, bulge: 3, stretch: 2, opacity: 1};

const BondEffect = GObject.registerClass({
    GTypeName: `DamlaBondEffect${Date.now()}`,
}, class BondEffect extends Shell.GLSLEffect {
    _init(params) {
        super._init(params);
        this._locations = {};
        for (const name in UNIFORMS)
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

    update(values) {
        for (const name in values)
            this.set_uniform_float(this._locations[name], UNIFORMS[name], values[name]);
        this.queue_repaint();
    }
});

/// Pencere katmanına eklediğimiz aktörler; camın arkasındaki görüntüye girmezler
export const overlays = new Set();
/// Boyu değişirken ya da başlığından sürüklenirken pencerenin ekranda görünen yeri: pencere -> dikdörtgen
export const shownRects = new Map();
export const shownRect = window => shownRects.get(window) ?? window.get_frame_rect();

/// Pencereyi yerleştirir, aldığı boyu döndürür. Satır satır büyüyen pencereler
/// (Terminal) tek çağrıda yalnızca boy değiştirebiliyor; konum ayrıca verilir.
export function placeWindow(window, x, y, width, height) {
    window.move_resize_frame(true, x, y, width, height);
    const got = window.get_frame_rect();
    if (got.x !== x || got.y !== y)
        window.move_frame(true, x, y);
    return window.get_frame_rect();
}

/// İki pencerenin arasındaki açıklık. axis 'x': a solda, 'y': a üstte.
export function seamOf(a, b, axis) {
    const [pos, size, across, length] = axis === 'x'
        ? ['x', 'width', 'y', 'height'] : ['y', 'height', 'x', 'width'];
    const from = Math.max(a[across], b[across]);
    const to = Math.min(a[across] + a[length], b[across] + b[length]);
    return {
        start: a[pos] + a[size], gap: b[pos] - a[pos] - a[size], from, length: to - from,
        share: (to - from) / Math.min(a[length], b[length]),
    };
}

/// İki pencere arasındaki cam. Pencerelerle aynı katmanda durur, üstlerine gelen
/// pencerenin altında kalır.
export class BondGlass {
    constructor(a, b, axis, onGone) {
        this.a = a;
        this.b = b;
        this.axis = axis;
        this._onGone = onGone;
        this._springs = {
            length: new Spring(0, 150, 20), bulge: new Spring(0, 260, 20), stretch: new Spring(0, 240, 22), fade: new Spring(0, 220, 30),
        };
        this._shift = 0;
        this._leaving = false;
        this._clones = [];

        this.actor = new St.Widget({clip_to_allocation: true});
        this._glass = new St.Widget({clip_to_allocation: true});
        this._backdrop = new St.Widget({clip_to_allocation: true});
        this._scene = new Clutter.Actor();
        this._backdrop.add_child(this._scene);
        this._backdrop.add_effect(new Shell.BlurEffect({
            mode: Shell.BlurMode.ACTOR, radius: 14, brightness: 1,
        }));
        this._glass.add_child(this._backdrop);
        this._effect = new BondEffect();
        this._glass.add_effect(this._effect);
        this.actor.add_child(this._glass);
        overlays.add(this.actor);
        global.window_group.add_child(this.actor);
        this._timeline = new Clutter.Timeline({actor: this.actor, duration: 1000, repeat_count: -1});
        this._timeline.connect('new-frame', () => this._frame(this._timeline.get_delta() / 1000));
        this._shown = true;
        this.restack();
    }

    get moving() {
        return this._timeline.is_playing();
    }

    get seam() {
        return this._seam;
    }

    /// Yanaşınca ortada beliren damla
    hint() {
        this._shift = 0;
        this._aim({length: HINT_LENGTH, bulge: HINT, fade: 1});
    }

    join() {
        this._aim({length: 1, bulge: 0, fade: 1});
    }

    /// length: kabarcığın cam boyunca uzunluğu, 0 ise kabarcık yok; shift: ortasının camın ortasından kayması
    setHover(length, shift = 0) {
        if (length)
            this._shift = shift;
        if (!this._leaving && this._shown)
            this._aim({bulge: length ? BULGE : 0, stretch: Math.max(0, length / 2 - BULGE)});
    }

    /// Pencereler görünmezken gizlenir, dönünce cam yeniden uzar.
    setShown(shown) {
        if (this._shown === shown || this._leaving)
            return;
        this._shown = shown;
        if (shown) {
            this.restack();
            this.actor.show();
            this.join();
        } else {
            this._timeline.stop();
            this.actor.hide();
            for (const s of Object.values(this._springs)) {
                s.target = 0;
                s.settle();
            }
        }
    }

    /// Cam incelip kopar.
    leave() {
        if (this._leaving)
            return;
        this._leaving = true;
        if (!this._shown) {
            this.destroy();
            return;
        }
        this._springs.length.stiffness = 260;
        this._springs.length.damping = 32;
        this._aim({length: 0, bulge: 0, stretch: 0, fade: 0});
    }

    _aim(targets) {
        for (const name in targets)
            this._springs[name].target = targets[name];
        if (St.Settings.get().enable_animations)
            this._timeline.start();
        else
            this._finish();
    }

    _frame(dt) {
        let settled = true;
        for (const [name, s] of Object.entries(this._springs)) {
            s.step(dt);
            // Oranlar piksel değil; yayın genel eşiği onlar için kaba kalır
            const near = name === 'bulge' || name === 'stretch' ? 0.2 : 0.004;
            settled &&= Math.abs(s.target - s.value) < near && Math.abs(s.velocity) < near * 10;
        }
        if (settled)
            this._finish();
        else
            this.sync();
    }

    _finish() {
        this._timeline.stop();
        Object.values(this._springs).forEach(s => s.settle());
        if (this._leaving)
            this.destroy();
        else
            this.sync();
    }

    /// Camı pencerelerinin hemen üstüne koyar, altında kalanları yeniden dizer.
    restack() {
        if (this._destroyed)
            return;
        const group = global.window_group;
        const order = group.get_children();
        const mine = [this.a, this.b].map(w => w.get_compositor_private())
            .filter(actor => actor && actor.get_parent() === group);
        const top = mine.sort((p, q) => order.indexOf(p) - order.indexOf(q)).at(-1);
        if (top && order[order.indexOf(this.actor) - 1] !== top)
            group.set_child_above_sibling(this.actor, top);

        this._scene.destroy_all_children();
        this._clones = [];
        for (const layer of group.get_children()) {
            if (layer === this.actor)
                break;
            if (overlays.has(layer) || !layer.visible)
                continue;
            const sources = layer.width > 0 && layer.height > 0
                ? [layer] : layer.get_children().filter(c => c.visible);
            for (const source of sources) {
                const clone = new Clutter.Clone({source});
                // Pencere aktörü konum sinyalinden sonra kayar; kopya kaynağına bağlı kalır
                if (source === layer)
                    clone.add_constraint(new Clutter.BindConstraint({source, coordinate: Clutter.BindCoordinate.POSITION}));
                else
                    clone.set_position(layer.x + source.x, layer.y + source.y);
                this._scene.add_child(clone);
                // Cam koparken kapanan pencerenin aktörü artık sorulmaz
                source.connectObject('destroy', () => {
                    this._clones = this._clones.filter(c => c.clone !== clone);
                }, clone);
                this._clones.push({clone, source, layer: source === layer ? null : layer, mine: mine.includes(source)});
            }
        }
        this.sync();
    }

    /// Pencerelerin son yerine göre çizer.
    sync() {
        if (this._destroyed || !this._shown)
            return;
        // Kapanan pencerenin son yeri kullanılır
        if (!this._frozen)
            this._rects = [shownRect(this.a), shownRect(this.b)];
        const [a, b] = this._rects;
        const seam = this._seam = seamOf(a, b, this.axis);
        const {length, bulge, stretch, fade} = this._springs;
        const along = this.axis === 'x';
        const thickness = Math.max(seam.gap, 2), span = Math.max(seam.length, 2);
        const middle = {main: seam.start + seam.gap / 2, cross: seam.from + seam.length / 2};
        const cx = along ? middle.main : middle.cross, cy = along ? middle.cross : middle.main;
        const width = Math.ceil(along ? thickness : span) + 2 * MARGIN;
        const height = Math.ceil(along ? span : thickness) + 2 * MARGIN;
        const x = Math.floor(cx - width / 2), y = Math.floor(cy - height / 2);

        this.actor.set_position(x, y);
        for (const actor of [this.actor, this._glass, this._backdrop])
            actor.set_size(width, height);
        this._scene.set_position(-x, -y);
        for (const {clone, source, layer, mine} of this._clones) {
            const sx = source.x + (layer?.x ?? 0), sy = source.y + (layer?.y ?? 0);
            clone.visible = mine || source.visible && sx < x + width && sx + source.width > x &&
                sy < y + height && sy + source.height > y;
        }

        const ox = x - SHIFT, oy = y - SHIFT;
        const box = r => [r.x + r.width / 2 - ox, r.y + r.height / 2 - oy, r.width / 2, r.height / 2];
        const half = Math.max(span / 2 * length.value, 0.5);
        this._effect.update({
            first: box(a), second: box(b),
            slab: [cx - ox, cy - oy, along ? thickness / 2 : half, along ? half : thickness / 2],
            bulge: [cx - ox + (along ? 0 : this._shift), cy - oy + (along ? this._shift : 0), Math.max(bulge.value, 0)],
            stretch: along ? [0, Math.max(stretch.value, 0)] : [Math.max(stretch.value, 0), 0],
            opacity: [clamp01(fade.value)],
        });
    }

    /// Pencerelerden biri kapandı: bundan sonra yerleri sorulmaz.
    freeze() {
        this._frozen = true;
    }

    destroy() {
        if (this._destroyed)
            return;
        this._destroyed = true;
        this._timeline.stop();
        overlays.delete(this.actor);
        this.actor.destroy();
        this._onGone?.(this);
    }
}
