import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {cloneScene} from './drops.js';
import {GlassEffect} from './glassEffect.js';
import {t} from './i18n.js';
import {label} from './widgets.js';

const WIDTH = 320;
const PADDING = 18;
const MARGIN = 40;          // cam gölgesi için boşluk (px)
const RADIUS = 24;
const LONGEST = 40;         // harf

/// Uygulama simgeleri; sığmayanlar yazılmaz
export function appIcons(icons, size = 18) {
    const box = new St.BoxLayout({style_class: 'damla-app-icons', y_align: Clutter.ActorAlign.CENTER});
    for (const gicon of icons.slice(0, 5))
        box.add_child(new St.Icon({gicon, icon_size: size}));
    return box;
}

/// Grup adı sorma: simgeler, kutu ve düğmeler. Klavye odağını çağıran verir.
export class NameForm {
    /// host: {submit(name), cancel(), verb(name)}; verb düğmede yazanı, geçersiz ad için null döndürür
    constructor(host) {
        this._host = host;
        this.actor = new St.BoxLayout({style_class: 'damla-stack', vertical: true, x_expand: true});
        this._icons = new St.Bin({x_align: Clutter.ActorAlign.START});
        this.entry = new St.Entry({style_class: 'damla-entry', hint_text: t('Grubun adı'), can_focus: true, x_expand: true});
        const text = this.entry.clutter_text;
        text.max_length = LONGEST;
        text.connect('text-changed', () => this._sync());
        text.connect('activate', () => this._submit());
        text.connect('key-press-event', (_a, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape)
                return Clutter.EVENT_PROPAGATE;
            host.cancel();
            return Clutter.EVENT_STOP;
        });
        const buttons = new St.BoxLayout({style_class: 'damla-row', x_align: Clutter.ActorAlign.END, x_expand: true});
        this.cancel = new St.Button({style_class: 'damla-text-button', label: t('Vazgeç')});
        this.cancel.connect('clicked', () => host.cancel());
        this.ok = new St.Button({style_class: 'damla-text-button suggested'});
        this.ok.connect('clicked', () => this._submit());
        buttons.add_child(this.cancel);
        buttons.add_child(this.ok);
        for (const child of [this._icons, this.entry, buttons])
            this.actor.add_child(child);
    }

    /// Boyu simgelere bağlı; ölçülmeden önce çağrılır
    fill(name, icons) {
        this._icons.set_child(appIcons(icons, 24));
        this.entry.text = name;
        this._sync();
    }

    focus() {
        this.entry.grab_key_focus();
        this.entry.clutter_text.set_selection(0, -1);
    }

    get _name() {
        return this.entry.text.trim();
    }

    _sync() {
        const verb = this._name ? this._host.verb(this._name) : null;
        this.ok.label = verb ?? t('Kaydet');
        this.ok.reactive = !!verb;
        this.ok.opacity = verb ? 255 : 110;
    }

    _submit() {
        if (this.ok.reactive)
            this._host.submit(this._name);
    }
}

/// Pencerelerin olduğu yerde açılan küçük cam kart. Dışına basınca kapanır.
export class NameCard {
    /// at: kartın ortası, host: {title, name, icons, verb(name), submit(name), closed()}
    constructor([x, y], host) {
        this._host = host;
        this.actor = new St.Widget({reactive: true, x: 0, y: 0, width: global.stage.width, height: global.stage.height});
        this.actor.connect('button-press-event', () => {
            this.close();
            return Clutter.EVENT_STOP;
        });
        const content = new St.BoxLayout({
            style_class: 'damla-stack damla-card', vertical: true, reactive: true, width: WIDTH - 2 * PADDING,
        });
        content.connect('button-press-event', () => Clutter.EVENT_STOP);
        content.add_child(label('damla-heading', {text: host.title}));
        this.form = new NameForm({
            verb: host.verb, cancel: () => this.close(),
            submit: name => {
                this.close();
                host.submit(name);
            },
        });
        this.form.fill(host.name, host.icons);
        content.add_child(this.form.actor);

        this._box = new St.Widget();
        this._box.set_pivot_point(0.5, 0.5);
        this.actor.add_child(this._box);
        Main.uiGroup.add_child(this.actor);
        this._box.add_child(content);
        const [, height] = content.get_preferred_height(WIDTH - 2 * PADDING);
        const full = {width: WIDTH, height: height + 2 * PADDING};
        content.set_position(MARGIN + PADDING, MARGIN + PADDING);

        const monitor = Main.layoutManager.monitors.find(m => x >= m.x && x < m.x + m.width && y >= m.y && y < m.y + m.height) ??
            Main.layoutManager.primaryMonitor;
        const fit = (v, size, from, room) => Math.round(Math.max(from + 10, Math.min(from + room - size - 10, v - size / 2)));
        this.rect = {x: fit(x, full.width, monitor.x, monitor.width), y: fit(y, full.height, monitor.y + Main.panel.height, monitor.height - Main.panel.height), ...full};
        const size = [full.width + 2 * MARGIN, full.height + 2 * MARGIN];
        this._box.set_position(this.rect.x - MARGIN, this.rect.y - MARGIN);
        this._box.set_size(...size);
        this._buildGlass(size, full);

        this._grab = Main.pushModal(this.actor, {actionMode: Shell.ActionMode.POPUP});
        this.form.focus();
        this._box.set({opacity: 0, scale_x: 0.9, scale_y: 0.9});
        this._box.ease({opacity: 255, scale_x: 1, scale_y: 1, duration: 200, mode: Clutter.AnimationMode.EASE_OUT_BACK});
    }

    _buildGlass([width, height], full) {
        const glass = new St.Widget({width, height, clip_to_allocation: true});
        const backdrop = new St.Widget({width, height, clip_to_allocation: true});
        const scene = cloneScene();
        scene.set_position(MARGIN - this.rect.x, MARGIN - this.rect.y);
        backdrop.add_child(scene);
        backdrop.add_effect(new Shell.BlurEffect({mode: Shell.BlurMode.ACTOR, radius: 24, brightness: 1}));
        glass.add_child(backdrop);
        const effect = new GlassEffect({tint: 0.42, adapt: 0.5});
        glass.add_effect(effect);
        effect.update({
            rects: [{cx: width / 2, cy: height / 2, hw: full.width / 2, hh: full.height / 2, radius: RADIUS}],
            links: [], blend: 1, opacity: 1,
        });
        this._box.insert_child_at_index(glass, 0);
    }

    close(animate = true) {
        if (this._closed)
            return;
        this._closed = true;
        Main.popModal(this._grab);
        this.actor.reactive = false;
        this._host.closed();
        if (!animate) {
            this.actor.destroy();
            return;
        }
        this._box.ease({
            opacity: 0, scale_x: 0.94, scale_y: 0.94, duration: 130, mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onStopped: () => this.actor.destroy(),
        });
    }
}
