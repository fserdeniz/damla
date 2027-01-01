import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {clamp01, cloneScene} from './drops.js';
import {GlassEffect, MAX_LINKS, RoundEffect} from './glassEffect.js';
import {t} from './i18n.js';
import {Spring} from './spring.js';
import {label} from './widgets.js';

export const THUMB = {width: 220, height: 138};     // küçük resmin sığdığı alan (px)
const RADIUS = 16;
const PADDING = 7;
const GAP = 14;
const LEFT = 20;            // ekran kenarı ile kartlar arası (px)
const MARGIN = 50;          // gölge ve yay taşması için boşluk (px)
const REACH = 18;           // çevrede açık kalma payı (px)
const STAGGER = 0.04;       // kartlar arası gecikme (sn)
const MAX_CARDS = 5;
const BUTTON = 28;
const FOOTER = 34;
export const SEED = 12;            // kenardan çıkarken damlanın yarı boyu (px)

const roundIcon = icon_name => new St.Bin({
    style_class: 'damla-shelf-button', width: BUTTON, height: BUTTON, opacity: 0,
    child: new St.Icon({icon_name, icon_size: 14}),
});

/// Cam bir damla: yerini ve boyunu yaylar belirler.
export class Blob {
    constructor(width, height) {
        this.width = width;
        this.height = height;
        this.delay = 0;
        this.leaving = false;
        this.springs = {
            cx: new Spring(0, 190, 21), cy: new Spring(0, 210, 23),
            hw: new Spring(SEED, 200, 23), hh: new Spring(SEED, 200, 23),
        };
        this.highlight = new Spring(0, 320, 34);
        this.actor = new St.Widget({width, height, opacity: 0});
    }

    setHover() {}
}

class ShotCard extends Blob {
    constructor(item, thumb) {
        const width = Math.max(96, thumb.width) + 2 * PADDING;
        const height = Math.max(64, thumb.height) + 2 * PADDING;
        super(width, height);
        this.item = item;
        const image = new St.Widget({
            content: thumb.content, width: thumb.width, height: thumb.height,
            x: Math.round((width - thumb.width) / 2), y: Math.round((height - thumb.height) / 2),
        });
        image.add_effect(new RoundEffect());
        this.copy = roundIcon('edit-copy-symbolic');
        this.trash = roundIcon('user-trash-symbolic');
        this.trash.set_position(width - PADDING - BUTTON - 6, PADDING + 6);
        this.copy.set_position(width - PADDING - 2 * BUTTON - 12, PADDING + 6);
        this._note = label('damla-shelf-note', {opacity: 0, text: item.age});
        for (const child of [image, this.copy, this.trash, this._note])
            this.actor.add_child(child);
    }

    /// Aramada bulunan yazı parçası; null ise çekilme zamanı yazar
    setMatch(text) {
        if (text === this._match)
            return;
        this._match = text;
        this._note.style = `max-width: ${this.width - 2 * PADDING - 30}px;`;
        this.setHover(this._part);
    }

    setHover(part) {
        this._part = part;
        for (const child of [this.copy, this.trash, this._note]) {
            child.ease({
                opacity: part || child === this._note && (this._said || this._match) ? 255 : 0,
                duration: 120, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
        }
        for (const name of ['copy', 'trash']) {
            if (part === name)
                this[name].add_style_pseudo_class('hover');
            else
                this[name].remove_style_pseudo_class('hover');
        }
        if (!this._said)
            this._note.text = part === 'copy' ? t('Kopyala') : part === 'trash' ? t('Çöpe at') : this._match ?? this.item.age;
        this._placeNote();
    }

    /// Yapılan işi kartın üstünde kısaca yazar.
    say(text) {
        if (this._saidId)
            GLib.source_remove(this._saidId);
        this._said = true;
        this._note.text = text;
        this._saidId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1400, () => {
            this._saidId = 0;
            this._said = false;
            this.setHover(this._part);
            return GLib.SOURCE_REMOVE;
        });
        this.setHover(this._part);
    }

    _placeNote() {
        const [, height] = this._note.get_preferred_height(-1);
        this._note.set_position(PADDING + 6, this.height - PADDING - 6 - height);
    }

    partAt(x, y) {
        for (const name of ['copy', 'trash']) {
            const b = this[name];
            if (x >= b.x && x < b.x + BUTTON && y >= b.y && y < b.y + BUTTON)
                return name;
        }
        return 'image';
    }

    destroy() {
        if (this._saidId)
            GLib.source_remove(this._saidId);
        this._saidId = 0;
        this.actor.destroy();
    }
}

class Footer extends Blob {
    constructor(text) {
        super(THUMB.width + 2 * PADDING, FOOTER);
        const row = new St.BoxLayout({
            style_class: 'damla-pill', width: this.width, height: FOOTER,
        });
        row.add_child(new St.Icon({
            icon_name: 'folder-pictures-symbolic', icon_size: 15, y_align: Clutter.ActorAlign.CENTER,
        }));
        this.label = label('damla-network-name', {text, x_expand: true});
        row.add_child(this.label);
        this.actor.add_child(row);
    }

    partAt() {
        return 'folder';
    }

    destroy() {
        this.actor.destroy();
    }
}

/// En üstteki arama kutusu. Klavye odağını yalnızca tıklanınca alır.
class SearchBox extends Blob {
    /// host: {onQuery(text), onEnter(), onEscape()}
    constructor(host) {
        super(THUMB.width + 2 * PADDING, FOOTER);
        const row = new St.BoxLayout({style_class: 'damla-pill', width: this.width, height: FOOTER});
        row.add_child(new St.Icon({
            icon_name: 'edit-find-symbolic', icon_size: 15, y_align: Clutter.ActorAlign.CENTER,
        }));
        this.entry = new St.Entry({
            style_class: 'damla-search', hint_text: t('Görüntülerdeki yazıda ara'), can_focus: true,
            x_expand: true, y_align: Clutter.ActorAlign.CENTER,
        });
        this._clear = new St.Icon({
            icon_name: 'edit-clear-symbolic', icon_size: 15, opacity: 0, y_align: Clutter.ActorAlign.CENTER,
        });
        row.add_child(this.entry);
        row.add_child(this._clear);
        this.actor.add_child(row);

        const {clutter_text: text} = this.entry;
        text.connect('text-changed', () => {
            this._clear.opacity = this.entry.text ? 200 : 0;
            host.onQuery(this.entry.text.trim());
        });
        text.connect('activate', () => host.onEnter());
        text.connect('key-press-event', (_a, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            if (this.entry.text)
                this.entry.text = '';
            else
                host.onEscape();
            return Clutter.EVENT_STOP;
        });
    }

    get focused() {
        return this.entry.clutter_text.has_key_focus();
    }

    partAt(x) {
        return this.entry.text && x > this.width - 36 ? 'clear' : 'search';
    }

    destroy() {
        this.actor.destroy();
    }
}

/// Ekranın sol kenarından çıkan ekran görüntüsü damlaları. Yalnızca çizer; imleç ve
/// tıklamalar dışarıdan (shelfHelper.js) gelir, çünkü sürüklemeyi o başlatır.
export class ShelfDrop {
    /// host: {area, edge, anchor, peek, searchable, thumb(item), onLayout(box, cards), onClosed(drop),
    ///        onQuery(text), onEnter(), onEscape()}
    /// area: üst bar ve dock dışında kalan alan, edge: kenarın x'i, anchor: çıkış noktasının y'si
    constructor(host) {
        this._host = host;
        this._blobs = [];       // ayrılanlar dahil çizilen her damla
        this._cards = [];
        this._offset = 0;
        this._items = [];
        this._hovered = null;
        this._closing = false;
        this._elapsed = 0;

        const {area, edge} = host;
        const width = LEFT + THUMB.width + 2 * PADDING + MARGIN;
        this.actor = new St.Widget({
            x: edge, y: area.y, width, height: area.height, clip_to_allocation: true,
        });
        this._glass = new St.Widget({width, height: area.height, clip_to_allocation: true});
        const backdrop = new St.Widget({width, height: area.height, clip_to_allocation: true});
        const scene = cloneScene();
        scene.set_position(-edge, -area.y);
        backdrop.add_child(scene);
        backdrop.add_effect(new Shell.BlurEffect({
            mode: Shell.BlurMode.ACTOR, radius: 16, brightness: 1,
        }));
        this._glass.add_child(backdrop);
        this._effect = new GlassEffect({tint: 0.28, adapt: 0.5});
        this._glass.add_effect(this._effect);
        this.actor.add_child(this._glass);
        this._source = {x: -SEED, y: host.anchor - area.y};

        Main.uiGroup.insert_child_below(this.actor, Main.layoutManager.panelBox);
        Main.layoutManager.trackChrome(this.actor, {affectsInputRegion: false});

        this._timeline = new Clutter.Timeline({actor: this.actor, duration: 1000, repeat_count: -1});
        this._timeline.connect('new-frame', () => this._frame(this._timeline.get_delta() / 1000));
    }

    get closing() {
        return this._closing;
    }

    get cards() {
        return this._cards;
    }

    /// Gösterilecek görüntüler, yeniden eskiye. Küçük resmi hazır olmayanlar atlanır.
    /// matches: arama sürüyorsa yol → bulunan yazı parçası, yoksa null
    setItems(items, text, matches = null) {
        if (this._closing)
            return;
        if (!!matches !== !!this._matches || matches && matches.query !== this._matches.query)
            this._offset = 0;
        this._items = this._host.peek ? items.slice(0, 1) : items;
        this._text = text;
        this._matches = matches;
        this._sync();
    }

    /// Arama kutusu klavyeyi kullanıyor mu
    get searching() {
        return !!this._search?.focused;
    }

    focusSearch() {
        // Sonuçlar azalıp çoğalırken kutu yerinden oynamasın
        this._top ??= this._search.target.y;
        this._search.entry.grab_key_focus();
    }

    clearSearch() {
        this._search.entry.text = '';
    }

    scroll(by) {
        const last = Math.max(0, this._items.length - this._cards.length);
        const offset = Math.max(0, Math.min(last, this._offset + by));
        if (offset === this._offset || this._closing)
            return;
        this._offset = offset;
        this._sync();
    }

    _sync() {
        const first = !this._blobs.length;
        const bars = this._host.peek ? 0 : this._host.searchable ? 2 : 1;
        const room = this._host.area.height - 2 * GAP - bars * (FOOTER + GAP);
        this._offset = Math.min(this._offset, Math.max(0, this._items.length - 1));
        const shown = [];
        let used = 0;
        for (const item of this._items.slice(this._offset)) {
            const old = this._cards.find(c => c.item.path === item.path);
            const thumb = old ? null : this._host.thumb(item);
            if (!old && !thumb)
                continue;
            const card = old ?? new ShotCard(item, thumb);
            if (shown.length === MAX_CARDS || used + card.height + GAP > room) {
                if (!old)
                    card.destroy();
                break;
            }
            used += card.height + GAP;
            shown.push(card);
        }

        for (const card of this._cards.filter(c => !shown.includes(c)))
            this._leave(card);
        this._cards = shown;
        const all = [...shown];
        if (!this._host.peek && (shown.length || this._matches)) {
            this._footer ??= new Footer(this._text);
            this._footer.label.text = this._text;
            all.push(this._footer);
            if (this._host.searchable) {
                this._search ??= new SearchBox(this._host);
                all.unshift(this._search);
            }
        } else {
            all.length = shown.length;
        }

        let fresh = 0;
        const total = all.reduce((sum, b) => sum + b.height, 0) + GAP * (all.length - 1);
        let y = Math.max(GAP, Math.min(this._top ?? this._source.y - total / 2, this._host.area.height - GAP - total));
        for (const blob of all) {
            const s = blob.springs;
            blob.target = {x: LEFT, y: Math.round(y), width: blob.width, height: blob.height};
            y += blob.height + GAP;
            if (!this._blobs.includes(blob)) {
                this._blobs.push(blob);
                this.actor.add_child(blob.actor);
                blob.from = first ? this._source.y : blob.target.y + blob.height / 2;
                s.cx.value = this._source.x;
                s.cy.value = blob.from;
                blob.start = this._elapsed + STAGGER * fresh++;
            }
            s.cx.target = LEFT + blob.width / 2;
            s.cy.target = blob.target.y + blob.height / 2;
            s.hw.target = blob.width / 2;
            s.hh.target = blob.height / 2;
        }

        for (const card of shown)
            card.setMatch(this._matches?.get(card.item.path) ?? null);

        // Kartlar azalınca imleç dışarıda kalabilir; eski alan geçerli kalsın
        const old = this._bounds;
        this._bounds = all.length ? {
            x: this._host.edge, y: this._host.area.y + all[0].target.y,
            width: LEFT + Math.max(...all.map(b => b.width)), height: total,
        } : null;
        if (old && (!this._bounds || old.height > this._bounds.height))
            this._oldBounds ??= old;
        if (!all.length) {
            this.close();
            return;
        }
        this._host.onLayout(this._bounds, shown.map(card => ({
            uri: card.item.uri, ...this._onScreen(card.target),
        })));
        this._animate();
    }

    _onScreen({x, y, width, height}) {
        return {x: this._host.edge + x, y: this._host.area.y + y, width, height};
    }

    /// Damla kenara geri çekilir ve yok olur.
    _leave(blob) {
        if (this._hovered?.blob === blob)
            this.hover(null);
        blob.leaving = true;
        const s = blob.springs;
        s.cx.target = this._source.x;
        s.hw.target = s.hh.target = SEED;
        for (const spring of Object.values(s)) {
            spring.stiffness = 300;
            spring.damping = 34;
        }
    }

    /// Ekran konumundaki damla ve parçası: 'image', 'copy', 'trash', 'folder', 'search', 'clear'
    hit(x, y) {
        if (this._closing)
            return null;
        for (const blob of [this._search, ...this._cards, this._footer]) {
            if (!blob)
                continue;
            const t = this._onScreen(blob.target);
            if (x >= t.x && x < t.x + t.width && y >= t.y && y < t.y + t.height)
                return {blob, item: blob.item ?? null, part: blob.partAt(x - t.x, y - t.y)};
        }
        return null;
    }

    hover(hit) {
        const old = this._hovered;
        if (old?.blob === hit?.blob && old?.part === hit?.part)
            return;
        this._hovered = hit;
        if (old && old.blob !== hit?.blob) {
            old.blob.highlight.target = 0;
            old.blob.setHover(null);
        }
        if (hit) {
            hit.blob.highlight.target = 1;
            hit.blob.setHover(hit.part);
        }
        this._animate();
    }

    contains(x, y) {
        const inside = b => b && x >= b.x && x < b.x + b.width + REACH &&
            y >= b.y - REACH && y < b.y + b.height + REACH;
        // İlk küçük resimler hâlâ hazırlanıyor
        if (!this._bounds && !this._closing)
            return true;
        if (inside(this._bounds)) {
            this._oldBounds = null;
            return true;
        }
        return !!inside(this._oldBounds);
    }

    _animate() {
        if (St.Settings.get().enable_animations) {
            this._draw();
            this._timeline.start();
        } else {
            this._finish();
        }
    }

    _frame(dt) {
        this._elapsed += dt;
        let settled = true;
        for (const blob of [...this._blobs]) {
            if (this._elapsed < blob.start) {
                settled = false;
                continue;
            }
            for (const s of [...Object.values(blob.springs), blob.highlight]) {
                s.step(dt);
                settled &&= s.settled;
            }
            if (blob.leaving && this._progress(blob) < 0.05)
                this._remove(blob);
        }
        if (this._closing && !this._blobs.length)
            this._destroy();
        else if (settled)
            this._finish();
        else
            this._draw();
    }

    _remove(blob) {
        this._blobs = this._blobs.filter(b => b !== blob);
        blob.destroy();
    }

    _finish() {
        this._timeline.stop();
        for (const blob of [...this._blobs]) {
            for (const s of [...Object.values(blob.springs), blob.highlight])
                s.settle();
            if (blob.leaving)
                this._remove(blob);
        }
        if (this._closing)
            this._destroy();
        else
            this._draw();
    }

    /// 0: kenarın içinde, 1: yerinde
    _progress(blob) {
        return (blob.springs.cx.value - this._source.x) / (LEFT + blob.width / 2 - this._source.x);
    }

    _draw() {
        const rects = [], links = [];
        let slowest = 1;
        for (const blob of this._blobs) {
            const {cx, cy, hw, hh} = blob.springs;
            const p = this._progress(blob);
            slowest = Math.min(slowest, p);
            const halfW = Math.max(hw.value, 1), halfH = Math.max(hh.value, 1);
            rects.push({
                cx: cx.value, cy: cy.value, hw: halfW, hh: halfH,
                radius: blob.height === FOOTER ? FOOTER / 2 : RADIUS,
                highlight: clamp01(blob.highlight.value),
            });
            // Boyun: kenar → damlanın sol yanı; uzadıkça incelir ve kopar
            if (links.length < MAX_LINKS) {
                links.push({
                    ax: -6, ay: blob.from + (cy.value - blob.from) * 0.5,
                    bx: cx.value - halfW * 0.6, by: cy.value, radius: 22 * clamp01(1.08 - p * 1.12),
                });
            }
            blob.actor.set_scale(2 * halfW / blob.width, 2 * halfH / blob.height);
            blob.actor.set_position(cx.value - halfW, cy.value - halfH);
            blob.actor.opacity = 255 * clamp01((p - 0.1) / 0.4);
        }
        this._effect.update({
            rects, links, blend: 1 + 30 * clamp01(1.05 - slowest), opacity: 1,
        });
    }

    close() {
        if (this._closing)
            return;
        this._closing = true;
        this.hover(null);
        for (const blob of this._blobs) {
            this._leave(blob);
            blob.start = 0;
            blob.springs.cy.target = blob.from = this._source.y;
        }
        this._animate();
    }

    /// Canlandırmadan, hemen kaldırır.
    destroy() {
        this._destroy();
    }

    _destroy() {
        if (this._destroyed)
            return;
        this._destroyed = this._closing = true;
        this._timeline.stop();
        for (const blob of this._blobs)
            blob.destroy();
        this._blobs = this._cards = [];
        Main.layoutManager.untrackChrome(this.actor);
        this.actor.destroy();
        this._host.onClosed(this);
    }
}
