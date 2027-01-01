import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {t} from './i18n.js';
import {appIcons, NameForm} from './nameForm.js';
import {unwatch, watch} from './settings.js';
import {iconButton, label} from './widgets.js';

const ROW = 46;             // satır yüksekliği (px)
const VISIBLE_ROWS = 6;     // kaydırmadan görünen satır
const CHIPS = 3;            // ana sayfada doğrudan açılabilen grup

/// Durum damlasındaki satır: son gruplar tek tıkla açılır, ok hepsini gösterir.
export class GroupRow {
    /// host: {close(), openPage(Page, item), resized()}
    constructor(groups, host) {
        this._groups = groups;
        this._host = host;
        this.actor = new St.BoxLayout({style_class: 'damla-layouts damla-group-row'});
        this.actor.add_child(new St.Icon({icon_name: 'user-bookmarks-symbolic', icon_size: 16, y_align: Clutter.ActorAlign.CENTER}));
        this._title = label('damla-tile-title', {x_expand: true});
        this._chips = new St.BoxLayout({style_class: 'damla-chips', x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        this._chips.layout_manager.homogeneous = true;
        this.more = iconButton('go-next-symbolic', () => host.openPage(GroupsPage, groups), 14);
        for (const child of [this._title, this._chips, this.more])
            this.actor.add_child(child);
        watch('groups', () => this._sync(), this);
        this.actor.connect('destroy', () => unwatch(this));
        this._sync();
    }

    get chips() {
        return this._chips.get_children();
    }

    translate() {
        this._title.text = this.more.accessible_name = t('Pencere grupları');
    }

    _sync() {
        const {list} = this._groups;
        this._chips.destroy_all_children();
        for (const {name} of list.slice(-CHIPS).reverse()) {
            const chip = new St.Button({style_class: 'damla-chip', x_expand: true, child: label('damla-chip-name', {text: name}), accessible_name: name});
            chip.child.x_align = Clutter.ActorAlign.CENTER;
            chip.connect('clicked', () => {
                this._host.close();
                this._groups.open(name);
            });
            this._chips.add_child(chip);
        }
        this._title.visible = !list.length;
        this._chips.visible = list.length > 0;
        this.translate();
    }
}

class Row {
    constructor(group, icons, host) {
        this.name = group.name;
        this._host = host;
        this.actor = new St.BoxLayout({style_class: 'damla-group', height: ROW, x_expand: true, reactive: true, track_hover: true});
        this._build(group, icons);
    }

    _build(group, icons) {
        const box = new St.BoxLayout({style_class: 'damla-row', x_expand: true});
        box.add_child(label('damla-network-name', {text: group.name, x_expand: true}));
        box.add_child(appIcons(icons));
        this.open = new St.Button({style_class: 'damla-group-open', child: box, x_expand: true, accessible_name: group.name});
        this.open.connect('clicked', () => this._host.open(group.name));
        this.edit = iconButton('document-edit-symbolic', () => this._host.edit(group.name), 14);
        this.edit.accessible_name = t('Yeniden adlandır');
        this.trash = iconButton('user-trash-symbolic', () => this.ask(), 14);
        this.trash.accessible_name = t('Sil');
        for (const child of [this.open, this.edit, this.trash])
            this.actor.add_child(child);
    }

    /// Silmeden önce satırın yerinde sorar.
    ask() {
        this.actor.destroy_all_children();
        this.actor.add_child(label('damla-group-question', {text: t('“{}” silinsin mi?', this.name), x_expand: true}));
        const no = new St.Button({style_class: 'damla-text-button small', label: t('Vazgeç'), y_align: Clutter.ActorAlign.CENTER});
        this.yes = new St.Button({style_class: 'damla-text-button small danger', label: t('Sil'), y_align: Clutter.ActorAlign.CENTER});
        no.connect('clicked', () => this._host.refresh());
        this.yes.connect('clicked', () => this._host.remove(this.name));
        this.actor.add_child(no);
        this.actor.add_child(this.yes);
    }
}

/// Kayıtlı gruplar: açma, adını değiştirme, silme ve şimdiki pencereleri kaydetme.
export class GroupsPage {
    /// host: {root, back(), close(), resized()}
    constructor(groups, host) {
        this._groups = groups;
        this._host = host;
        this._asking = null;        // {name}: adı değişen grup, {windows}: kaydedilecekler
        this.rows = [];
        this.actor = new St.BoxLayout({style_class: 'damla-stack', vertical: true});

        const head = new St.BoxLayout({style_class: 'damla-row'});
        this._back = iconButton('go-previous-symbolic', () => this._asking ? this._endAsk() : host.back());
        head.add_child(this._back);
        this._heading = label('damla-heading', {x_expand: true});
        head.add_child(this._heading);
        this.actor.add_child(head);

        this._list = new St.BoxLayout({vertical: true, x_expand: true});
        this._scroll = new St.ScrollView({hscrollbar_policy: St.PolicyType.NEVER, overlay_scrollbars: true, x_expand: true});
        this._scroll.add_child(this._list);
        this._message = label('damla-hint');
        this._message.clutter_text.set({line_wrap: true, ellipsize: 0});
        this.save = new St.Button({style_class: 'damla-text-button', label: t('Şimdiki pencereleri kaydet'), x_align: Clutter.ActorAlign.END});
        this.save.connect('clicked', () => this._askSave());
        this.form = new NameForm({
            verb: name => this._verb(name), submit: name => this._submit(name), cancel: () => this._endAsk(),
        });
        for (const child of [this._scroll, this._message, this.save, this.form.actor])
            this.actor.add_child(child);

        watch('groups', () => this.refresh(), this);
        this.refresh();
    }

    get title() {
        return t('Pencere grupları');
    }

    /// Ad yazılırken imleç uzaklaşsa da damla kapanmasın
    get busy() {
        return !!this._asking;
    }

    leave() {
        unwatch(this);
        this._release();
    }

    refresh() {
        const {_groups: groups} = this, {list} = groups;
        this._list.destroy_all_children();
        this.rows = list.reverse().map(group => new Row(group, groups.icons(group), {
            open: name => {
                this._host.close();
                groups.open(name);
            },
            edit: name => this._ask({name}, name, groups.icons(group)),
            remove: name => groups.remove(name),
            refresh: () => this.refresh(),
        }));
        this.rows.forEach(r => this._list.add_child(r.actor));
        // Kaydırma çubuğu çöp kutusunun üstüne binmesin
        this._list.style = this.rows.length > VISIBLE_ROWS ? 'padding-right: 12px;' : null;
        this._scroll.height = ROW * Math.min(this.rows.length, VISIBLE_ROWS);
        this._syncView();
    }

    _syncView() {
        const asking = this._asking, some = this.rows.length > 0;
        this._heading.text = !asking ? this.title : asking.name ? t('Yeniden adlandır') : t('Grubu kaydet');
        this._scroll.visible = !asking && some;
        this._message.visible = !asking && !some;
        this._message.text = t('Yan yana çalıştığınız pencereleri bir adla kaydedin, sonra tek tıkla hepsini aynı yerlerinde açın.');
        this.save.visible = !asking;
        this.save.reactive = this._groups.current().length > 1;
        this.save.opacity = this.save.reactive ? 255 : 110;
        this.form.actor.visible = !!asking;
        this._host.resized();
    }

    _askSave() {
        const windows = this._groups.current();
        if (windows.length < 2)
            return;
        this._ask({windows}, this._groups.suggest(windows), windows.map(w =>
            Shell.WindowTracker.get_default().get_window_app(w).get_icon()));
    }

    _ask(what, name, icons) {
        this._asking = what;
        this.form.fill(name, icons);
        this._syncView();
        this._grab ??= Main.pushModal(this._host.root, {actionMode: Shell.ActionMode.POPUP});
        this.form.focus();
    }

    _verb(name) {
        const exists = !!this._groups.find(name);
        if (this._asking?.name)
            return exists && name !== this._asking.name ? null : t('Kaydet');
        return exists ? t('Güncelle') : t('Kaydet');
    }

    _submit(name) {
        const {name: old, windows} = this._asking;
        this._endAsk();
        if (old)
            this._groups.rename(old, name);
        else
            this._groups.save(name, windows.filter(w => w.get_compositor_private()));
    }

    _release() {
        if (this._grab)
            Main.popModal(this._grab);
        this._grab = null;
        this._asking = null;
    }

    _endAsk() {
        this._release();
        this._syncView();
    }
}
