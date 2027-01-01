import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {LAYOUTS, layoutName} from './arrange.js';
import {mark, t} from './i18n.js';
import {layoutIcon} from './layoutIcon.js';
import {iconButton, label} from './widgets.js';

const TITLE = mark('Pencereler');

/// Durum damlasındaki düzen satırı: ekrandaki pencereleri tek tıkla dizer, geri alır.
export class LayoutRow {
    constructor(arranger, close) {
        const n = arranger.windows().length;
        this.actor = new St.BoxLayout({style_class: 'damla-layouts'});
        this._title = label('damla-tile-title', {text: t(TITLE), x_expand: true});
        this.actor.add_child(this._title);
        this.buttons = new Map();
        this._names = [];
        if (n > 1) {
            for (const kind of LAYOUTS) {
                const button = new St.Button({
                    style_class: 'damla-button', y_align: Clutter.ActorAlign.CENTER,
                    child: layoutIcon(kind, n, 26, 18),
                });
                this._add(kind, button, layoutName(kind, n), () => arranger.arrange(kind), close);
            }
        }
        if (arranger.canUndo)
            this._add('undo', iconButton('edit-undo-symbolic', () => {}), mark('Geri al'), () => arranger.undo(), close);
        this.actor.visible = this.buttons.size > 0;
    }

    translate() {
        this._title.text = t(TITLE);
        for (const [button, name] of this._names)
            button.accessible_name = button.child.accessible_name = t(name);
    }

    _add(key, button, name, action, close) {
        // Üstüne gelince başlık yerine ne yapacağı yazar
        button.connect('notify::hover', () => {
            const hovered = [...this.buttons.values()].find(b => b.hover);
            this._title.text = hovered ? hovered.accessible_name : t(TITLE);
        });
        button.accessible_name = t(name);
        this._names.push([button, name]);
        button.connect('clicked', () => {
            close();
            action();
        });
        this.buttons.set(key, button);
        this.actor.add_child(button);
    }
}
