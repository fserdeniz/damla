import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';

export const MAX_RECTS = 25;
export const MAX_LINKS = 12;

const [DECLARATIONS] = [new TextDecoder().decode(GLib.file_get_contents(
    Gio.File.new_for_uri(import.meta.url).get_parent().get_child('glass.glsl').get_path())[1])];
const CODE = 'cogl_color_out = glass(cogl_tex_coord_in[0].xy * size) * opacity;';

const UNIFORMS = {
    size: 2, rects: 4, radii: 1, links: 4, link_radii: 1, highlight: 1,
    rect_count: 1, link_count: 1, blend: 1, opacity: 1, tint: 1, adapt: 1,
};

const ROUND_DECLARATIONS = `
uniform sampler2D tex;
uniform vec2 size;
uniform float radius;
`;
const ROUND_CODE = `
vec2 uv = cogl_tex_coord_in[0].xy;
vec2 q = abs(uv - 0.5) * size - size * 0.5 + radius + 1.0;
float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
cogl_color_out = texture2D(tex, uv) * clamp(0.5 - d, 0.0, 1.0) * cogl_color_in.a;
`;

/// Önizlemenin köşelerini, ekrandaki boyutundan bağımsız sabit yarıçapla yuvarlar.
export const RoundEffect = GObject.registerClass({
    GTypeName: `DamlaRoundEffect${Date.now()}`,
}, class RoundEffect extends Shell.GLSLEffect {
    _init(params) {
        super._init(params);
        this._size = this.get_uniform_location('size');
        this.set_uniform_float(this.get_uniform_location('radius'), 1, [9]);
    }

    vfunc_build_pipeline() {
        this.add_glsl_snippet(Shell.SnippetHook.FRAGMENT, ROUND_DECLARATIONS, ROUND_CODE, true);
    }

    vfunc_paint_target(node, paintContext) {
        const [ok, width, height] = this.get_target_size();
        if (ok)
            this.set_uniform_float(this._size, 2, [width, height]);
        super.vfunc_paint_target(node, paintContext);
    }
});

export const GlassEffect = GObject.registerClass({
    GTypeName: `DamlaGlassEffect${Date.now()}`,
}, class GlassEffect extends Shell.GLSLEffect {
    _init({tint = 0.20, adapt = 0, ...params} = {}) {
        super._init(params);
        this._locations = {};
        for (const name in UNIFORMS)
            this._locations[name] = this.get_uniform_location(name);
        this.set_uniform_float(this._locations.tint, 1, [tint]);
        this.set_uniform_float(this._locations.adapt, 1, [adapt]);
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

    /// shapes: {rects: [{cx, cy, hw, hh, radius, highlight}], links: [{ax, ay, bx, by, radius}], blend, opacity}
    update(shapes) {
        const set = (name, values) =>
            this.set_uniform_float(this._locations[name], UNIFORMS[name], values);
        const pad = (values, length) =>
            values.concat(new Array(length - values.length).fill(0));

        const rects = shapes.rects.slice(0, MAX_RECTS);
        const links = shapes.links.slice(0, MAX_LINKS);
        set('rects', pad(rects.flatMap(r => [r.cx, r.cy, r.hw, r.hh]), MAX_RECTS * 4));
        set('radii', pad(rects.map(r => Math.min(r.radius, r.hw, r.hh)), MAX_RECTS));
        set('highlight', pad(rects.map(r => r.highlight ?? 0), MAX_RECTS));
        set('links', pad(links.flatMap(l => [l.ax, l.ay, l.bx, l.by]), MAX_LINKS * 4));
        set('link_radii', pad(links.map(l => l.radius), MAX_LINKS));
        set('rect_count', [rects.length]);
        set('link_count', [links.length]);
        set('blend', [Math.max(shapes.blend, 0.5)]);
        set('opacity', [shapes.opacity]);
        this.queue_repaint();
    }
});
