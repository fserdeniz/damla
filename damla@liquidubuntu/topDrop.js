import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {clamp01, cloneScene} from './drops.js';
import {GlassEffect} from './glassEffect.js';
import {Spring} from './spring.js';

const RADIUS = 24;
const GAP = 10;         // üst bar ile damla arası (px)
const EDGE = 10;        // ekran kenarına en az uzaklık (px)
const MARGIN = 50;      // gölge ve yay taşması için boşluk (px)
const REACH = 14;       // damlanın çevresinde açık kalma payı (px)

/// Üst bardaki bir düğmenin altından sarkan tek cam damla.
/// content: {actor, busy, moving, step(dt), settle(), leave(), onResize, onClose}
export class TopDrop {
    constructor(button, content, onClosed) {
        this.button = button;
        this._content = content;
        this._onClosed = onClosed;
        this._closing = false;

        const {panelBox, primaryMonitor: monitor} = Main.layoutManager;
        const [bx] = button.get_transformed_position();
        const [bw] = button.get_transformed_size();
        this._bar = {x: bx, width: bw, bottom: panelBox.y + panelBox.height};
        this._monitor = monitor;

        this.actor = new St.Widget({reactive: true, clip_to_allocation: true});
        this.actor.connect('button-press-event', () => {
            this.close();
            return Clutter.EVENT_STOP;
        });
        this._glass = new St.Widget({clip_to_allocation: true});
        this._backdrop = new St.Widget({clip_to_allocation: true});
        this._scene = cloneScene();
        this._backdrop.add_child(this._scene);
        this._backdrop.add_effect(new Shell.BlurEffect({
            mode: Shell.BlurMode.ACTOR, radius: 24, brightness: 1,
        }));
        this._glass.add_child(this._backdrop);
        this._effect = new GlassEffect({tint: 0.34, adapt: 0.5});
        this._glass.add_effect(this._effect);
        this.actor.add_child(this._glass);

        // Kartın boş yerine basmak damlayı kapatmasın
        content.actor.reactive = true;
        content.actor.connect('button-press-event', () => Clutter.EVENT_STOP);
        this.actor.add_child(content.actor);

        // Barın altında dursun: damla barın alt kenarından sızıyor görünür
        Main.uiGroup.insert_child_below(this.actor, panelBox);
        Main.layoutManager.trackChrome(this.actor, {affectsInputRegion: true});

        this._springs = {
            cx: new Spring(0, 200, 23), cy: new Spring(0, 210, 21),
            hw: new Spring(0, 190, 22), hh: new Spring(0, 210, 23),
            // İçeriğin ölçeği: açılırken camla birlikte büyür. Ayrı durur, çünkü sayfa
            // değişince yalnızca cam boy değiştirir, yazılar ezilmez.
            sw: new Spring(0, 190, 22), sh: new Spring(0, 210, 23),
        };
        this._layout(true);
        content.onResize = () => this._layout();
        content.onClose = () => this.close();

        this._timeline = new Clutter.Timeline({
            actor: this.actor, duration: 1000, repeat_count: -1,
        });
        this._timeline.connect('new-frame', () => this._frame(this._timeline.get_delta() / 1000));
        this._animate();
    }

    /// Kaydırıcı sürüklenirken ya da ağa bağlanırken imleç dışarı çıksa da kapanma
    get busy() {
        return this._content.busy || !!this._content.page?.busy;
    }

    get closing() {
        return this._closing;
    }

    _animate() {
        if (St.Settings.get().enable_animations) {
            this._draw();
            this._timeline.start();
        } else if (this._closing) {
            this._destroy();
        } else {
            this._finish();
        }
    }

    _layout(first = false) {
        if (this._closing)
            return;
        const {actor} = this._content;
        const [, width] = actor.get_preferred_width(-1);
        const [, height] = actor.get_preferred_height(width);
        const {_bar: bar, _monitor: m, _springs: s} = this;
        const center = bar.x + bar.width / 2;
        const x = Math.round(Math.max(m.x + EDGE,
            Math.min(center - width / 2, m.x + m.width - width - EDGE)));
        // Küçülen damlanın altında kalan imleç "dışarı çıktı" sayılmasın
        if (this.target && height < this.target.height)
            this._keep = Math.max(this.target.height, this._keep ?? 0);
        this.target = {x, y: bar.bottom + GAP, width, height};

        const left = Math.max(m.x, Math.floor(Math.min(x, bar.x) - MARGIN));
        const right = Math.min(m.x + m.width, Math.ceil(Math.max(x + width, bar.x + bar.width) + MARGIN));
        this.origin = {x: left, y: bar.bottom};
        this.actor.set_position(left, bar.bottom);
        this._width = right - left;
        // Küçülürken cam eski boyundan iner; alanı hemen daraltmak altını keser
        this._fit(first ? height : Math.max(height, 2 * s.hh.value));
        this._scene.set_position(-left, -bar.bottom);

        this._source = {x: center - left, y: -12};
        s.cx.target = x + width / 2 - left;
        s.cy.target = GAP + height / 2;
        s.hw.target = width / 2;
        s.hh.target = height / 2;
        if (first) {
            s.cx.value = this._source.x;
            s.cy.value = this._source.y;
            s.hw.value = Math.min(bar.width / 2, 40);
            s.hh.value = 10;
            this._unit = {w: width / 2, h: height / 2};
            s.sw.value = s.hw.value;
            s.sh.value = s.hh.value;
            s.sw.target = this._unit.w;
            s.sh.target = this._unit.h;
        } else {
            if (this._opened || this._content.moving)
                this._soften();
            this._animate();
        }
    }

    _fit(height) {
        for (const a of [this.actor, this._glass, this._backdrop])
            a.set_size(this._width, GAP + height + MARGIN);
    }

    /// Açık damla boy değiştirirken sallanmaz. Merkez ve boy aynı yayla gider ki
    /// üst kenar yerinde dursun.
    _soften() {
        const {cx, cy, hw, hh} = this._springs;
        for (const spring of [cx, cy, hw, hh]) {
            spring.stiffness = 170;
            spring.damping = 26;
        }
    }

    _frame(dt) {
        const springs = Object.values(this._springs);
        springs.forEach(s => s.step(dt));
        this._content.step(dt);
        if (this._closing && this._progress() < 0.06)
            this._destroy();
        else if (springs.every(s => s.settled) && !this._content.moving)
            this._finish();
        else
            this._draw();
    }

    _finish() {
        this._timeline.stop();
        Object.values(this._springs).forEach(s => s.settle());
        this._content.settle();
        this._opened = true;
        this._fit(this.target.height);
        this._draw();
    }

    /// 0: barın içinde, 1: yerinde
    _progress() {
        const end = GAP + this.target.height / 2;
        return (this._springs.cy.value - this._source.y) / (end - this._source.y);
    }

    _draw() {
        const {cx, cy, hw, hh, sw, sh} = this._springs;
        const p = this._progress();
        const left = clamp01(1.08 - p * 1.12);
        const halfW = Math.max(hw.value, 1), halfH = Math.max(hh.value, 1);

        const rects = [{cx: cx.value, cy: cy.value, hw: halfW, hh: halfH, radius: RADIUS}];
        // Bar yüzeyindeki kabarıklık; damla koptukça çekilir
        if (left > 0) {
            rects.push({
                cx: this._source.x, cy: -4 - 8 * (1 - left),
                hw: this._bar.width / 2 * (0.5 + 0.5 * left), hh: 6, radius: 6,
            });
        }
        this._effect.update({
            rects,
            links: [{
                ax: this._source.x, ay: -6,
                bx: cx.value, by: cy.value - halfH * 0.6, radius: 30 * left,
            }],
            blend: 1 + 38 * left,
            opacity: this._closing ? clamp01(p / 0.12) : 1,
        });

        const {actor} = this._content;
        const scaleX = Math.max(sw.value, 1) / this._unit.w, scaleY = Math.max(sh.value, 1) / this._unit.h;
        actor.set_scale(scaleX, scaleY);
        // Cam kenarının parlak çizgisinin içinde kalsın
        actor.set_clip(0, 0, 2 * halfW / scaleX, (2 * halfH - 4) / scaleY);
        actor.set_position(cx.value - halfW, cy.value - halfH);
        actor.opacity = 255 * clamp01((p - 0.35) / 0.5);
    }

    contains(x, y) {
        const {_bar: bar, target: t} = this;
        if (y < bar.bottom)
            return x >= bar.x && x < bar.x + bar.width;
        if (x < Math.min(t.x - REACH, bar.x) || x >= Math.max(t.x + t.width + REACH, bar.x + bar.width))
            return false;
        if (y < t.y + t.height + REACH) {
            this._keep = null;
            return true;
        }
        return !!this._keep && y < t.y + this._keep + REACH;
    }

    close() {
        if (this._closing)
            return;
        this._closing = true;
        this._content.leave();
        this.actor.reactive = false;
        this._content.actor.reactive = false;
        Main.layoutManager.untrackChrome(this.actor);
        const s = this._springs;
        s.cx.target = this._source.x;
        s.cy.target = this._source.y;
        s.hw.target = Math.min(this._bar.width / 2, 40);
        s.hh.target = 10;
        // İçerik o anki boyundan bara doğru büzülür
        const {w, h} = this._unit;
        this._unit = {w: this.target.width / 2, h: this.target.height / 2};
        s.sw.value *= this._unit.w / w;
        s.sh.value *= this._unit.h / h;
        s.sw.target = s.hw.target;
        s.sh.target = s.hh.target;
        for (const spring of Object.values(s)) {
            spring.stiffness = 320;
            spring.damping = 34;
        }
        this._animate();
    }

    _destroy() {
        if (this._destroyed)
            return;
        this._destroyed = true;
        this._content.leave();
        this._timeline?.stop();
        this._content.onResize = this._content.onClose = null;
        this.actor.destroy();
        this._onClosed(this);
    }

    destroy() {
        this._destroy();
    }
}
