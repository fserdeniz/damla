import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {GlassEffect, MAX_LINKS, RoundEffect} from './glassEffect.js';
import {t} from './i18n.js';
import {Spring} from './spring.js';
import {layoutCards, PADDING, PILL_GAP, PILL_HEIGHT} from './layout.js';

const RADIUS = 16;
const STAGGER = 0.045;      // kartlar arası gecikme (sn)
const PEEK_DELAY = 260;     // kartın üstünde bekleyince gerçek boy önizleme (ms)
const MARGIN = 60;          // gölge ve yay taşması için boşluk (px)

export const clamp01 = x => Math.max(0, Math.min(1, x));

/// Pencerenin canlı görüntüsü: gölgesiz, tam çerçeve boyutunda.
function cloneWindow(metaWindow) {
    const frame = metaWindow.get_frame_rect();
    const buffer = metaWindow.get_buffer_rect();
    const box = new Clutter.Actor({
        width: frame.width, height: frame.height, clip_to_allocation: true,
    });
    box.add_child(new Clutter.Clone({
        source: metaWindow.get_compositor_private(),
        x: buffer.x - frame.x, y: buffer.y - frame.y,
    }));
    return box;
}

/// Dock'un ardındaki sahnenin canlı kopyası. window_group'un kendi boyutu sıfır
/// olduğundan tek parça kopyalanamaz; katmanları tek tek kopyalanır.
export function cloneScene() {
    const scene = new Clutter.Actor();
    for (const layer of global.window_group.get_children()) {
        if (layer.visible) {
            const sources = layer.width > 0 && layer.height > 0
                ? [layer] : layer.get_children().filter(c => c.visible);
            for (const source of sources) {
                scene.add_child(new Clutter.Clone({
                    source, x: layer.x + (source === layer ? 0 : source.x),
                    y: layer.y + (source === layer ? 0 : source.y),
                }));
            }
        }
    }
    return scene;
}

class Card {
    constructor(metaWindow, app, drops) {
        this.window = metaWindow;
        this.springs = {
            cx: new Spring(0, 190, 21), cy: new Spring(0, 230, 23),
            hw: new Spring(0, 200, 23), hh: new Spring(0, 200, 23),
        };
        this.highlight = new Spring(0, 320, 34);
        this.delay = 0;

        const frame = metaWindow.get_frame_rect();
        this.size = {width: frame.width, height: frame.height};

        this.actor = new St.Widget({reactive: true, track_hover: true});
        this.preview = cloneWindow(metaWindow);
        this.preview.add_effect(new RoundEffect());
        this.actor.add_child(this.preview);

        this.close = new St.Button({
            style_class: 'damla-close', opacity: 0, x: 14, y: 14,
            child: new St.Icon({icon_name: 'window-close-symbolic', icon_size: 12}),
        });
        this.actor.add_child(this.close);
        this.close.connect('clicked', () => metaWindow.delete(global.get_current_time()));

        this.pill = new St.BoxLayout({
            style_class: 'damla-pill', height: PILL_HEIGHT, opacity: 0, reactive: true,
        });
        this.pill.add_child(app.create_icon_texture(18));
        this.title = new St.Label({
            text: metaWindow.get_title() || app.get_name(),
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this.pill.add_child(this.title);
        if (metaWindow.minimized) {
            const badge = new St.Label({
                text: t('Küçültülmüş'), style_class: 'damla-badge',
                y_align: Clutter.ActorAlign.CENTER,
            });
            // Yer daralınca rozet değil, pencere adı kısalsın
            badge.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
            this.pill.add_child(badge);
        }

        this.actor.connect('notify::hover', () => drops.hoverChanged(this));
        for (const part of [this.actor, this.pill]) {
            // Basış arka plana ulaşırsa damlalar pencere seçilmeden kapanır
            part.connect('button-press-event', () => Clutter.EVENT_STOP);
            part.connect('button-release-event', (_a, event) => {
                if (event.get_button() === Clutter.BUTTON_MIDDLE)
                    metaWindow.delete(global.get_current_time());
                else if (event.get_button() === Clutter.BUTTON_PRIMARY)
                    drops.activate(this);
                return Clutter.EVENT_STOP;
            });
        }
        this.unmanagedId = metaWindow.connect('unmanaged', () => drops.removeCard(this));
    }

    destroy() {
        this.window.disconnect(this.unmanagedId);
        this.actor.destroy();
        this.pill.destroy();
    }
}

/// Bir dock ikonundan çıkan pencere damlaları.
export class Drops {
    constructor(icon, windows, dockActor, onClosed) {
        this.icon = icon;
        this._onClosed = onClosed;
        this._closing = false;
        this._elapsed = 0;

        const [ix, iy] = icon.get_transformed_position();
        const [iw, ih] = icon.get_transformed_size();
        this.iconRect = {x: ix, y: iy, width: iw, height: ih};
        const monitor = Main.layoutManager.findMonitorForActor(icon)
            ?? Main.layoutManager.primaryMonitor;
        this._area = {
            x: monitor.x, y: monitor.y + Main.panel.height,
            width: monitor.width, height: monitor.height - Main.panel.height,
        };

        this.actor = new St.Widget({reactive: true, clip_to_allocation: true});
        this.actor.connect('button-press-event', () => {
            this.close();
            return Clutter.EVENT_STOP;
        });

        // Zemin: pencerelerin canlı görüntüsü -> blur -> cam gölgelendirici
        this._glass = new St.Widget({clip_to_allocation: true});
        this._backdrop = new St.Widget({clip_to_allocation: true});
        this._scene = cloneScene();
        this._backdrop.add_child(this._scene);
        this._backdrop.add_effect(new Shell.BlurEffect({
            mode: Shell.BlurMode.ACTOR, radius: 14, brightness: 1,
        }));
        this._glass.add_child(this._backdrop);
        this._effect = new GlassEffect({adapt: 0.55});
        this._glass.add_effect(this._effect);
        this.actor.add_child(this._glass);

        this.cards = windows.map(w => new Card(w, icon.app, this));
        for (const card of this.cards) {
            this.actor.add_child(card.actor);
            this.actor.add_child(card.pill);
        }

        // Dock'un altında dursun: boyun dock camının içinden uzuyor görünür
        let layer = dockActor;
        while (layer.get_parent() && layer.get_parent() !== Main.uiGroup)
            layer = layer.get_parent();
        Main.uiGroup.insert_child_below(this.actor, layer);
        Main.layoutManager.trackChrome(this.actor, {affectsInputRegion: true});

        this._relayout(true);

        this._timeline = new Clutter.Timeline({
            actor: this.actor, duration: 1000, repeat_count: -1,
        });
        this._timeline.connect('new-frame', () => this._frame(this._timeline.get_delta() / 1000));
        if (St.Settings.get().enable_animations) {
            this._draw();
            this._timeline.start();
        } else {
            this._finish();
        }
    }

    get closing() {
        return this._closing;
    }

    _relayout(first = false) {
        const targets = layoutCards(this.cards.map(c => c.size), this.iconRect, this._area);
        const icon = this.iconRect;

        if (first) {
            const x0 = Math.min(icon.x, ...targets.map(t => t.x)) - MARGIN;
            const x1 = Math.max(icon.x + icon.width, ...targets.map(t => t.x + t.width)) + MARGIN;
            const y0 = Math.min(...targets.map(t => t.y)) - MARGIN;
            const y1 = icon.y + icon.height;
            const left = Math.max(this._area.x, Math.floor(x0));
            const top = Math.max(this._area.y, Math.floor(y0));
            const width = Math.min(this._area.x + this._area.width, Math.ceil(x1)) - left;
            const height = Math.ceil(y1) - top;
            this.origin = {x: left, y: top};
            this.actor.set_position(left, top);
            for (const a of [this.actor, this._glass, this._backdrop])
                a.set_size(width, height);
            this._scene.set_position(-left, -top);
            this.source = {
                x: icon.x + icon.width / 2 - left,
                y: icon.y + icon.height / 2 - top,
            };
        }

        this.cards.forEach((card, i) => {
            const t = targets[i];
            const s = card.springs;
            card.target = t;
            s.cx.target = t.x + t.width / 2 - this.origin.x;
            s.cy.target = t.y + t.height / 2 - this.origin.y;
            s.hw.target = t.width / 2;
            s.hh.target = t.height / 2;
            if (first) {
                card.delay = i * STAGGER;
                s.cx.value = this.source.x;
                s.cy.value = this.source.y;
                s.hw.value = s.hh.value = 14;
            }

            card.actor.set_size(t.width, t.height);
            const inner = {width: t.width - 2 * PADDING, height: t.height - 2 * PADDING};
            const scale = Math.min(inner.width / card.size.width, inner.height / card.size.height);
            card.preview.set_scale(scale, scale);
            card.preview.set_position(
                Math.round((t.width - card.size.width * scale) / 2),
                Math.round((t.height - card.size.height * scale) / 2));
            card.pill.style = `max-width: ${Math.round(t.width - 24)}px;`;
        });
        this._timeline?.start();
    }

    _frame(dt) {
        this._elapsed += dt;
        let settled = true;
        for (const card of this.cards) {
            if (this._elapsed < card.delay) {
                settled = false;
                continue;
            }
            for (const s of [...Object.values(card.springs), card.highlight]) {
                s.step(dt);
                settled &&= s.settled;
            }
        }
        if (this._closing && this.cards.every(c => this._progress(c) < 0.06)) {
            this._destroy();
            return;
        }
        if (settled)
            this._finish();
        else
            this._draw();
    }

    _finish() {
        this._timeline.stop();
        for (const card of this.cards) {
            for (const s of [...Object.values(card.springs), card.highlight])
                s.settle();
        }
        this._draw();
    }

    /// 0: ikonun içinde, 1: yerinde
    _progress(card) {
        const {cy} = card.springs;
        const end = card.target.y + card.target.height / 2 - this.origin.y;
        return (this.source.y - cy.value) / Math.max(this.source.y - end, 1);
    }

    _draw() {
        const rects = [];
        const links = [];
        let slowest = 1;

        for (const card of this.cards) {
            const {cx, cy, hw, hh} = card.springs;
            const p = this._progress(card);
            slowest = Math.min(slowest, p);

            rects.push({
                cx: cx.value, cy: cy.value, hw: Math.max(hw.value, 1), hh: Math.max(hh.value, 1),
                radius: RADIUS, highlight: clamp01(card.highlight.value),
            });

            // Etiket kartın altından sonradan sarkar
            const drip = clamp01((p - 0.62) / 0.33);
            const [, pillWidth] = card.pill.get_preferred_width(-1);
            const width = Math.min(pillWidth, card.target.width - 24);
            const pillY = cy.value + hh.value + (PILL_GAP + PILL_HEIGHT / 2) * drip
                - (1 - drip) * PILL_HEIGHT / 2;
            if (drip > 0) {
                rects.push({
                    cx: cx.value, cy: pillY,
                    hw: width / 2 * (0.4 + 0.6 * drip), hh: PILL_HEIGHT / 2,
                    radius: PILL_HEIGHT / 2, highlight: clamp01(card.highlight.value) * 0.9,
                });
            }
            card.pill.set_size(width, PILL_HEIGHT);
            card.pill.set_position(
                Math.round(cx.value - width / 2), Math.round(pillY - PILL_HEIGHT / 2));
            card.pill.opacity = 255 * clamp01((drip - 0.4) / 0.6);

            // Boyun: ikon -> kartın alt kenarı; uzadıkça incelir ve kopar
            if (links.length < MAX_LINKS) {
                links.push({
                    ax: this.source.x, ay: this.source.y,
                    bx: cx.value + (this.source.x - cx.value) * 0.25,
                    by: cy.value + hh.value * 0.6,
                    radius: 25 * clamp01(1.08 - p * 1.12),
                });
            }

            card.actor.set_scale(
                2 * hw.value / card.target.width, 2 * hh.value / card.target.height);
            card.actor.set_position(cx.value - hw.value, cy.value - hh.value);
            card.actor.opacity = 255 * clamp01((p - 0.05) / 0.25);
        }

        this._effect.update({
            rects, links,
            blend: 1 + 42 * clamp01(1.05 - slowest),
            opacity: this._closing ? clamp01(slowest / 0.12) : 1,
        });
    }

    hoverChanged(card) {
        if (this._closing)
            return;
        const hover = card.actor.hover || card === this._hot;
        card.highlight.target = hover ? 1 : 0;
        card.close.ease({opacity: hover ? 255 : 0, duration: 120});
        if (St.Settings.get().enable_animations)
            this._timeline.start();
        else
            this._finish();

        if (this._peekId)
            GLib.source_remove(this._peekId);
        this._peekId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, hover ? PEEK_DELAY : 60, () => {
            this._peekId = 0;
            this._peek(this._hot ?? this.cards.find(c => c.actor.hover) ?? null);
            return GLib.SOURCE_REMOVE;
        });
    }

    cardAt(x, y) {
        if (this._closing)
            return null;
        return this.cards.find(({target: t}) => x >= t.x && x < t.x + t.width &&
            y >= t.y && y < t.y + t.height + PILL_GAP + PILL_HEIGHT) ?? null;
    }

    /// Sürükleme sırasında kabuk imleç olaylarını almaz; kart dışarıdan işaretlenir.
    setHot(card) {
        if (card === this._hot)
            return;
        const old = this._hot;
        this._hot = card;
        for (const c of [old, card]) {
            if (c && this.cards.includes(c))
                this.hoverChanged(c);
        }
    }

    /// Pencereyi kendi yerinde, gerçek boyutunda gösterir.
    _peek(card) {
        if (card === this._peeked)
            return;
        this._peeked = card;
        const old = this._peekActor;
        this._peekActor = null;
        old?.ease({opacity: 0, duration: 160, onStopped: () => old.destroy()});
        if (!card)
            return;

        const frame = card.window.get_frame_rect();
        const layer = new Clutter.Actor({opacity: 0});
        layer.add_child(new St.Widget({
            style: 'background-color: rgba(0,0,0,0.35);',
            x: this._area.x, y: this._area.y, width: this._area.width, height: this._area.height,
        }));
        const clone = cloneWindow(card.window);
        clone.set_position(frame.x, frame.y);
        layer.add_child(clone);
        Main.uiGroup.insert_child_below(layer, this.actor);
        layer.ease({opacity: 255, duration: 180});
        this._peekActor = layer;
    }

    activate(card) {
        const {window} = card;
        this.close();
        Main.activateWindow(window);
    }

    removeCard(card) {
        if (this._hot === card)
            this._hot = null;
        if (this._peeked === card)
            this._peek(null);
        // Kalan kartlar toplanınca imleç dışarıda kalabilir; eski alan geçerli kalsın
        this._oldBounds ??= this._bounds();
        this.cards = this.cards.filter(c => c !== card);
        card.destroy();
        if (!this.cards.length)
            this._destroy();
        else if (!this._closing)
            this._relayout();
    }

    _bounds() {
        const icon = this.iconRect;
        const reach = 18;
        const targets = this.cards.map(c => c.target);
        return {
            x0: Math.min(icon.x, ...targets.map(t => t.x)) - reach,
            x1: Math.max(icon.x + icon.width, ...targets.map(t => t.x + t.width)) + reach,
            y0: Math.min(...targets.map(t => t.y)) - reach,
            y1: icon.y,
        };
    }

    /// İmleç ikonda, kartlarda ya da ikisinin arasındaysa açık kalır.
    contains(x, y) {
        const icon = this.iconRect;
        const inside = b => b && x >= b.x0 && x < b.x1 && y >= b.y0 && y < b.y1;
        if ((x >= icon.x && x < icon.x + icon.width && y >= icon.y - 40) || inside(this._bounds())) {
            this._oldBounds = null;
            return true;
        }
        return inside(this._oldBounds);
    }

    close() {
        if (this._closing)
            return;
        this._closing = true;
        if (this._peekId) {
            GLib.source_remove(this._peekId);
            this._peekId = 0;
        }
        this._peek(null);
        this.actor.reactive = false;
        Main.layoutManager.untrackChrome(this.actor);
        for (const card of this.cards) {
            card.actor.reactive = card.pill.reactive = false;
            card.delay = 0;
            card.highlight.target = 0;
            const s = card.springs;
            s.cx.target = this.source.x;
            s.cy.target = this.source.y;
            s.hw.target = s.hh.target = 14;
            for (const spring of Object.values(s)) {
                spring.stiffness = 330;
                spring.damping = 34;
            }
        }
        if (St.Settings.get().enable_animations)
            this._timeline.start();
        else
            this._destroy();
    }

    _destroy() {
        if (this._destroyed)
            return;
        this._destroyed = true;
        this._timeline.stop();
        if (this._peekId)
            GLib.source_remove(this._peekId);
        this._peekId = 0;
        this._peekActor?.destroy();
        this._peekActor = null;
        for (const card of this.cards)
            card.destroy();
        this.cards = [];
        this.actor.destroy();
        this._onClosed(this);
    }

    destroy() {
        this._destroy();
    }
}
