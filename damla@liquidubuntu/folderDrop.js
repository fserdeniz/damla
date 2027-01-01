import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {clamp01, cloneScene} from './drops.js';
import {GlassEffect, MAX_LINKS} from './glassEffect.js';
import {Blob, SEED} from './shelfDrop.js';
import {label} from './widgets.js';

const WIDTH = 236;
const HEAD = 38;
const ROW = 34;
const INSET = 8;
const MAX_ROWS = 10;        // kaydırmadan görünen satır
const GAP = 14;             // sütunlar arası (px)
const EDGE = 10;
const MARGIN = 50;          // gölge ve yay taşması için boşluk (px)
const REACH = 16;           // çevrede açık kalma payı (px)
const SCROLL_ZONE = 22;     // listenin ucunda kendiliğinden kaydıran şerit (px)
const SCROLL_STEP = 14;     // her yoklamada kayan yol (px)
const RADIUS = 18;

const line = (style_class, {name, gicon}, bold) => {
    const box = new St.BoxLayout({style_class, height: bold ? HEAD : ROW, width: WIDTH - 2 * INSET});
    box.add_child(new St.Icon({gicon, icon_size: 16, y_align: Clutter.ActorAlign.CENTER}));
    box.add_child(label(bold ? 'damla-title' : 'damla-folder-name', {text: name, x_expand: true}));
    return box;
};

/// Bir klasörün içindekiler: başlık (klasörün kendisi) ve alt klasörleri
class Column extends Blob {
    constructor(folder, children, rows) {
        super(WIDTH, HEAD + rows * ROW + 2 * INSET);
        this.folder = folder;
        this.children = children;
        this.opened = null;         // alt sütunu açık olan satır
        this._view = rows * ROW;
        this._offset = 0;
        this._head = line('damla-folder', folder, true);
        this._head.set_position(INSET, INSET);
        this.actor.add_child(this._head);
        const clip = new St.Widget({
            x: INSET, y: INSET + HEAD, width: WIDTH - 2 * INSET, height: this._view, clip_to_allocation: true,
        });
        this._list = new St.BoxLayout({vertical: true});
        clip.add_child(this._list);
        this.actor.add_child(clip);
        this._rows = children.map(child => {
            const row = line('damla-folder', child, false);
            if (!child.writable)
                row.opacity = 130;
            this._list.add_child(row);
            return row;
        });
    }

    get _maxOffset() {
        return Math.max(0, this.children.length * ROW - this._view);
    }

    /// Sütun içi konumdaki klasör: null boşluk, {folder, index}; başlıkta index -1
    at(x, y) {
        if (x < 0 || x >= WIDTH || y < 0 || y >= this.height)
            return null;
        if (y < INSET + HEAD)
            return {folder: this.folder, index: -1};
        const index = Math.floor((y - INSET - HEAD + this._offset) / ROW);
        return y < INSET + HEAD + this._view && index < this.children.length
            ? {folder: this.children[index], index} : {folder: null, index: -2};
    }

    setHover(index) {
        this._hovered = index;
        this._restyle();
    }

    _restyle() {
        const style = (row, name, on) =>
            on ? row.add_style_pseudo_class(name) : row.remove_style_pseudo_class(name);
        style(this._head, 'hover', this._hovered === -1 && !!this.folder.uri);
        this._rows.forEach((row, i) => {
            style(row, 'hover', this._hovered === i);
            style(row, 'checked', this.children[i] === this.opened);
        });
    }

    open(folder) {
        this.opened = folder;
        this._restyle();
    }

    /// İmleç listenin ucundayken uzun listeyi kaydırır; kaydıysa true.
    nudge(y) {
        const top = INSET + HEAD;
        const by = y >= top && y < top + SCROLL_ZONE ? -SCROLL_STEP
            : y >= top + this._view - SCROLL_ZONE && y < top + this._view ? SCROLL_STEP : 0;
        const offset = Math.max(0, Math.min(this._maxOffset, this._offset + by));
        if (!by || offset === this._offset)
            return false;
        this._offset = offset;
        this._list.ease({translation_y: -offset, duration: 60, mode: Clutter.AnimationMode.LINEAR});
        return true;
    }

    /// Bırakılabilen yerler, sütun içi konumla
    zones() {
        const top = INSET + HEAD, all = [];
        // Kenar payları da en yakın satıra sayılır
        all.push({x: 0, y: 0, width: WIDTH, height: top, uri: this.folder.writable ? this.folder.uri : null});
        this.children.forEach((child, i) => {
            const from = Math.max(top, top + i * ROW - this._offset);
            const to = Math.min(top + this._view, top + (i + 1) * ROW - this._offset);
            if (to > from)
                all.push({x: 0, y: from, width: WIDTH, height: to - from, uri: child.writable ? child.uri : null});
        });
        all.push({x: 0, y: top + this._view, width: WIDTH, height: INSET, uri: null});
        return all;
    }

    rowCenter(folder) {
        const i = this.children.indexOf(folder);
        return INSET + HEAD + i * ROW - this._offset + ROW / 2;
    }

    destroy() {
        this.actor.destroy();
    }
}

/// Sürüklerken açılan klasör sütunları. Yalnızca çizer; bırakılanı yardımcı süreç alır.
/// Yaylar ekran konumu taşır; çizerken katmanın köşesi çıkarılır.
export class FolderDrop {
    /// host: {area, anchor: {x, y, width, height}, icon, above, onZones(box, zones), onClosed(drop)}
    /// anchor: sütunun çıktığı yer, icon: imlecin geldiği simge (kartlar varsa ikisi ayrıdır)
    /// above: dock simgesinin üstünde aç; değilse klasör simgesinin yanında
    constructor(host) {
        this._host = host;
        this._columns = [];
        this._blobs = [];
        this._closing = false;
        this._side = 1;
        this._box = null;

        this.actor = new St.Widget({clip_to_allocation: true});
        this._glass = new St.Widget({clip_to_allocation: true});
        this._backdrop = new St.Widget({clip_to_allocation: true});
        this._scene = cloneScene();
        this._backdrop.add_child(this._scene);
        this._backdrop.add_effect(new Shell.BlurEffect({
            mode: Shell.BlurMode.ACTOR, radius: 20, brightness: 1,
        }));
        this._glass.add_child(this._backdrop);
        this._effect = new GlassEffect({tint: 0.32, adapt: 0.5});
        this._glass.add_effect(this._effect);
        this.actor.add_child(this._glass);
        Main.uiGroup.insert_child_below(this.actor, Main.layoutManager.panelBox);
        Main.layoutManager.trackChrome(this.actor, {affectsInputRegion: false});

        this._timeline = new Clutter.Timeline({actor: this.actor, duration: 1000, repeat_count: -1});
        this._timeline.connect('new-frame', () => this._frame(this._timeline.get_delta() / 1000));
    }

    get closing() {
        return this._closing;
    }

    get columns() {
        return this._columns;
    }

    /// parent sütununun satırından (ya da ilk kez simgeden) yeni sütun açar. Yer yoksa false.
    add(folder, children, parent = null) {
        const {area, anchor, above} = this._host;
        if (parent)
            this.truncate(parent);
        const room = Math.floor((area.height - 2 * EDGE - HEAD - 2 * INSET) / ROW);
        const column = new Column(folder, children, Math.min(children.length, MAX_ROWS, room));
        const {width, height} = column;

        let x, y, from;
        if (!parent && above) {
            x = anchor.x + anchor.width / 2 - width / 2;
            y = anchor.y - 34 - height;
            from = {x: anchor.x + anchor.width / 2, y: anchor.y + anchor.height / 2};
        } else {
            const base = parent ? parent.target : anchor;
            const places = {1: base.x + base.width + GAP, [-1]: base.x - GAP - width};
            const fits = side => places[side] >= area.x + EDGE && places[side] + width <= area.x + area.width - EDGE;
            if (!parent && !fits(1))
                this._side = -1;
            if (!fits(this._side)) {
                column.destroy();
                return false;
            }
            x = places[this._side];
            const middle = parent ? parent.target.y + parent.rowCenter(folder) : anchor.y + anchor.height / 2;
            y = middle - INSET - HEAD / 2;
            from = {x: this._side > 0 ? base.x + base.width - 20 : base.x + 20, y: middle};
        }
        x = Math.round(Math.max(area.x + EDGE, Math.min(x, area.x + area.width - EDGE - width)));
        y = Math.round(Math.max(area.y + EDGE, Math.min(y, area.y + area.height - EDGE - height)));

        column.target = {x, y, width, height};
        column.from = from;
        const s = column.springs;
        s.cx.value = from.x;
        s.cy.value = from.y;
        s.cx.target = x + width / 2;
        s.cy.target = y + height / 2;
        s.hw.target = width / 2;
        s.hh.target = height / 2;
        this._columns.push(column);
        this._blobs.push(column);
        this.actor.add_child(column.actor);
        parent?.open(folder);
        this._grow();
        this._publish();
        this._animate();
        return true;
    }

    /// Verilen sütundan sonrakileri kapatır.
    truncate(column) {
        const index = this._columns.indexOf(column);
        const gone = this._columns.splice(index + 1);
        gone.forEach(c => this._leave(c));
        column.open(null);
        if (gone.length) {
            this._publish();
            this._animate();
        }
    }

    _leave(column) {
        column.leaving = true;
        const s = column.springs;
        s.cx.target = column.from.x;
        s.cy.target = column.from.y;
        s.hw.target = s.hh.target = SEED;
        for (const spring of Object.values(s)) {
            spring.stiffness = 320;
            spring.damping = 34;
        }
    }

    /// Çizim alanı sütunları ve çıkış noktalarını kapsar; kapanana kadar küçülmez.
    _grow() {
        const {area} = this._host;
        const all = this._columns.flatMap(c => [c.target, {...c.from, width: 0, height: 0}]);
        if (this._box)
            all.push({x: this._box.x + MARGIN, y: this._box.y + MARGIN, width: this._box.width - 2 * MARGIN, height: this._box.height - 2 * MARGIN});
        const x = Math.floor(Math.min(...all.map(r => r.x)) - MARGIN);
        const y = Math.floor(Math.min(...all.map(r => r.y)) - MARGIN);
        const width = Math.ceil(Math.max(...all.map(r => r.x + r.width)) + MARGIN) - x;
        const height = Math.ceil(Math.max(...all.map(r => r.y + r.height)) + MARGIN) - y;
        this._box = {x, y, width, height};
        // Komşu ekrana taşma
        const left = Math.max(x, area.x);
        this.actor.set_position(left, y);
        for (const a of [this.actor, this._glass, this._backdrop])
            a.set_size(Math.min(x + width, area.x + area.width) - left, height);
        this._scene.set_position(-left, -y);
        this._origin = {x: left, y};
    }

    _publish() {
        const all = this._columns.map(c => c.target);
        const x = Math.min(...all.map(r => r.x)), y = Math.min(...all.map(r => r.y));
        const box = {
            x, y, width: Math.max(...all.map(r => r.x + r.width)) - x,
            height: Math.max(...all.map(r => r.y + r.height)) - y,
        };
        this._host.onZones(box, this._columns.flatMap(c =>
            c.zones().map(z => ({...z, x: z.x + c.target.x, y: z.y + c.target.y}))));
    }

    /// {column, folder, index} ya da null
    hit(x, y) {
        for (const column of this._columns) {
            const found = column.at(x - column.target.x, y - column.target.y);
            if (found)
                return {column, ...found};
        }
        return null;
    }

    hover(hit) {
        for (const column of this._columns)
            column.setHover(column === hit?.column ? hit.index : null);
    }

    /// Uzun listeyi imlecin durduğu uca doğru kaydırır.
    nudge(hit, y) {
        if (hit?.column.nudge(y - hit.column.target.y))
            this._publish();
    }

    contains(x, y) {
        const inside = (r, reach) => x >= r.x - reach && x < r.x + r.width + reach &&
            y >= r.y - reach && y < r.y + r.height + reach;
        if (this._columns.some(c => inside(c.target, REACH)) || inside(this._host.icon, 4))
            return true;
        // Simge ile ilk sütun arasındaki yol
        const a = this._host.icon, b = this._columns[0]?.target;
        if (!b)
            return false;
        const left = Math.min(a.x, b.x), top = Math.min(a.y, b.y);
        return inside({
            x: left, y: top, width: Math.max(a.x + a.width, b.x + b.width) - left,
            height: Math.max(a.y + a.height, b.y + b.height) - top,
        }, 0);
    }

    _animate() {
        if (St.Settings.get().enable_animations) {
            this._draw();
            this._timeline.start();
        } else {
            this._finish();
        }
    }

    _progress({springs: {hw}, width}) {
        return (hw.value - SEED) / (width / 2 - SEED);
    }

    _frame(dt) {
        let settled = true;
        for (const blob of [...this._blobs]) {
            for (const s of Object.values(blob.springs)) {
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
            for (const s of Object.values(blob.springs))
                s.settle();
            if (blob.leaving)
                this._remove(blob);
        }
        if (this._closing)
            this._destroy();
        else
            this._draw();
    }

    _draw() {
        const {x: ox, y: oy} = this._origin;
        const rects = [], links = [];
        let slowest = 1;
        for (const blob of this._blobs) {
            const {cx, cy, hw, hh} = blob.springs;
            const p = this._progress(blob);
            slowest = Math.min(slowest, p);
            const halfW = Math.max(hw.value, 1), halfH = Math.max(hh.value, 1);
            rects.push({cx: cx.value - ox, cy: cy.value - oy, hw: halfW, hh: halfH, radius: RADIUS});
            if (links.length < MAX_LINKS) {
                links.push({
                    ax: blob.from.x - ox, ay: blob.from.y - oy, bx: cx.value - ox, by: cy.value - oy,
                    radius: 20 * clamp01(1.05 - p * 1.15),
                });
            }
            blob.actor.set_scale(2 * halfW / blob.width, 2 * halfH / blob.height);
            blob.actor.set_position(cx.value - halfW - ox, cy.value - halfH - oy);
            blob.actor.opacity = 255 * clamp01((p - 0.25) / 0.5);
        }
        this._effect.update({
            rects, links, blend: 1 + 26 * clamp01(1.05 - slowest), opacity: 1,
        });
    }

    close() {
        if (this._closing)
            return;
        this._closing = true;
        this.hover(null);
        this._blobs.forEach(b => this._leave(b));
        this._columns = [];
        this._animate();
    }

    destroy() {
        this._destroy();
    }

    _destroy() {
        if (this._destroyed)
            return;
        this._destroyed = this._closing = true;
        this._timeline.stop();
        this._blobs.forEach(b => b.destroy());
        this._blobs = this._columns = [];
        Main.layoutManager.untrackChrome(this.actor);
        this.actor.destroy();
        this._host.onClosed(this);
    }
}
