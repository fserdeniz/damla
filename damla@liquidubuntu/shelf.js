import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import Gettext from 'gettext';

import {InjectionManager} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {call, listFolder} from './files.js';
import {t} from './i18n.js';
import {paced, read, unwatch, watch} from './settings.js';
import {ShelfDrop, THUMB} from './shelfDrop.js';
import {TextIndex} from './shelfText.js';

const DWELL = 280;          // kenarda bekleme (ms)
const GRACE = 300;          // imleç ayrılınca kapanma payı (ms)
const PEEK = 5000;          // yeni görüntünün kendiliğinden görünme süresi (ms)
const POLL = 60;
const SETTLE = 200;         // klasör değişince okumadan önce (ms)
const FRESH = 30;           // bu kadar saniyeden yeni dosya "yeni çekildi" sayılır
const KNOWN = 500;          // izlenen ve aranan en çok görüntü
const LIMIT = 40;           // rafta gezilen en çok görüntü
const MIN_QUERY = 2;        // aramaya başlanan harf sayısı
const PRELOAD = 6;          // küçük resmi önceden hazırlanan görüntü
const NUB = {width: 6, height: 72};
const BUTTONS = Clutter.ModifierType.BUTTON1_MASK | Clutter.ModifierType.BUTTON2_MASK |
    Clutter.ModifierType.BUTTON3_MASK;

// Resimler'de ve masaüstünde yalnızca ekran görüntüsü adını taşıyanlar alınır
const SHOT_NAME = /^(screenshot|ekran görüntüsü)/i;
const ATTRIBUTES = 'standard::name,standard::type,standard::is-hidden,standard::fast-content-type,time::modified';

function ageText(time) {
    const minutes = Math.floor((Date.now() / 1000 - time) / 60);
    if (minutes < 1)
        return t('Az önce');
    if (minutes < 60)
        return t('{} dk önce', minutes);
    if (minutes < 24 * 60)
        return t('{} sa önce', Math.floor(minutes / 60));
    return GLib.DateTime.new_from_unix_local(time).format('%-d %B, %H:%M');
}

/// Ekran görüntülerini ekranın sol kenarında toplar.
export class Shelf {
    constructor(helper) {
        this._helper = helper;
        this._listener = message => this._onMessage(message);
        helper.listen(this._listener);
        this._all = [];                 // bütün görüntüler, yeniden eskiye
        this._query = '';
        this._thumbs = new Map();       // yol → {content, width, height, time}; okunamayan: {time}
        this._closing = new Set();
        this._cancellable = new Gio.Cancellable();
        this._known = null;             // ilk okumaya kadar null: eskiler "yeni" sayılmasın

        this._nub = new St.Button({style_class: 'damla-nub', ...NUB, visible: false});
        this._nub.connect('notify::hover', () => this._hoverChanged());
        this._nub.connect('clicked', () => this._open());
        Main.layoutManager.addChrome(this._nub, {trackFullscreen: true});

        const pictures = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_PICTURES) ?? GLib.get_home_dir();
        // Kabuğun kaydettiği klasörün adı sistem diline göre değişir
        const name = Gettext.dgettext('gnome-shell', 'Screenshots');
        this._folders = [
            {file: Gio.File.new_for_path(GLib.build_filenamev([pictures, name])), accepts: () => true},
        ];
        // "Ekran Görüntüsü" uygulaması son seçilen klasöre kaydeder; çoğu zaman bunlardan biridir
        const desktop = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP);
        for (const path of new Set([pictures, desktop].filter(Boolean)))
            this._folders.push({file: Gio.File.new_for_path(path), accepts: n => SHOT_NAME.test(n)});
        for (const folder of this._folders) {
            folder.monitor = folder.file.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
            folder.monitor.connect('changed', () => this._queueRefresh());
        }

        Main.screenshotUI?.connectObject('screenshot-taken', () => this._queueRefresh(), this);
        Main.overview.connectObject(
            'showing', () => this._close(),
            'hidden', () => this._syncNub(), this);
        Main.layoutManager.connectObject('monitors-changed', () => {
            this._close();
            this._syncNub();
        }, this);
        global.display.connectObject('workareas-changed', () => this._syncNub(), this);

        watch('shelf-text', () => this._syncTexts(), this);
        this._syncTexts();

        // Kendiliğinden beliren damla bir sonraki ekran görüntüsüne girmesin
        const vanish = () => this._vanish();
        this._injections = new InjectionManager();
        for (const method of ['screenshot', 'screenshot_area', 'screenshot_stage_to_content']) {
            this._injections.overrideMethod(Shell.Screenshot.prototype, method, original =>
                function (...args) {
                    vanish();
                    return original.call(this, ...args);
                });
        }
        this._queueRefresh();
    }

    destroy() {
        this._destroyed = true;
        unwatch(this);
        this._helper.unlisten(this._listener);
        this._injections.clear();
        this._cancellable.cancel();
        Main.screenshotUI?.disconnectObject(this);
        Main.overview.disconnectObject(this);
        Main.layoutManager.disconnectObject(this);
        global.display.disconnectObject(this);
        for (const {monitor} of this._folders)
            monitor.cancel();
        for (const id of ['_refreshId', '_dwellId', '_pollId'])
            this._clear(id);
        this._drop?.destroy();
        for (const drop of [...this._closing])
            drop.destroy();
        this._texts?.destroy();
        this._nub.destroy();
        this._thumbs.clear();
    }

    /// Yazı okuma kapatılınca o ana dek okunanlar da silinir.
    _syncTexts() {
        const wanted = TextIndex.available && read('shelf-text');
        if (wanted === !!this._texts)
            return;
        this._close();
        this._texts?.destroy();
        this._texts = wanted ? new TextIndex(() => {
            if (this._drop && this._query)
                this._show();
        }) : null;
        if (!wanted)
            TextIndex.forget();
        else if (this._known)
            this._texts.update(this._all);
    }

    get drop() {
        return this._drop ?? null;
    }

    _clear(id) {
        if (this[id])
            GLib.source_remove(this[id]);
        this[id] = 0;
    }

    // ---- görüntüler

    _queueRefresh() {
        this._clear('_refreshId');
        this._refreshId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE, () => {
            this._refreshId = 0;
            this._refresh().catch(e => {
                if (!this._destroyed)
                    logError(e, 'Damla: ekran görüntüleri okunamadı');
            });
            return GLib.SOURCE_REMOVE;
        });
    }

    async _list({file: folder, accepts}) {
        const found = [];
        for (const info of await listFolder(folder, ATTRIBUTES, this._cancellable)) {
            const name = info.get_name();
            const type = info.get_attribute_string('standard::fast-content-type') ?? '';
            if (info.get_file_type() !== Gio.FileType.REGULAR || info.get_is_hidden() ||
                !type.startsWith('image/') || !accepts(name))
                continue;
            const file = folder.get_child(name);
            const time = info.get_attribute_uint64('time::modified');
            found.push({
                path: file.get_path(), uri: file.get_uri(), type, time,
                get age() {
                    return ageText(time);
                },
            });
        }
        return found;
    }

    async _refresh() {
        const turn = this._turn = (this._turn ?? 0) + 1;
        const lists = await Promise.all(this._folders.map(f => this._list(f)));
        const items = lists.flat()
            .sort((a, b) => b.time - a.time || b.path.localeCompare(a.path)).slice(0, KNOWN);
        await Promise.all(items.slice(0, PRELOAD).map(item => this._loadThumb(item)));
        if (this._destroyed || turn !== this._turn)
            return;

        // Küçük resmi açılamayanlar resim değildir ya da hâlâ yazılıyordur
        this._all = items.filter(i => !this._thumbs.has(i.path) || this._thumbs.get(i.path).content);
        for (const path of [...this._thumbs.keys()]) {
            if (!items.some(i => i.path === path))
                this._thumbs.delete(path);
        }
        const [newest] = this._all;
        const isNew = this._known && newest && !this._known.has(newest.path) &&
            Date.now() / 1000 - newest.time < FRESH;
        this._known = new Set(this._all.map(i => i.path));
        this._syncNub();
        this._texts?.update(this._all);
        if (this._drop)
            this._show();
        else if (isNew && read('shelf-peek'))
            this._open(true);
    }

    /// Rafta gösterilecekleri seçer: arama varsa yazısı uyanlar, yoksa en yeniler.
    _show() {
        this._showItems().catch(e => {
            if (!this._destroyed)
                logError(e, 'Damla: raf');
        });
    }

    async _showItems() {
        const turn = this._showTurn = (this._showTurn ?? 0) + 1;
        const query = this._query;
        let items = this._all, matches = null;
        if (query) {
            matches = new Map();
            matches.query = query;
            for (const item of this._all) {
                const found = this._texts.match(item, query);
                if (found !== null)
                    matches.set(item.path, found);
            }
            items = items.filter(i => matches.has(i.path));
        }
        const count = items.length, waiting = this._texts?.pending ?? 0;
        let text = t('Tüm görüntüler · {}', count);
        if (query)
            text = (count ? t('{} sonuç', count) : t('Sonuç yok')) + (waiting ? ` · ${t('{} görüntü okunuyor', waiting)}` : '');
        items = items.slice(0, LIMIT);

        const drop = this._drop;
        const missing = items.slice(0, PRELOAD).filter(i => !this._thumbs.has(i.path));
        if (missing.length) {
            // Hazır olanlar beklemeden görünsün
            if (items.some(i => this._thumbs.get(i.path)?.content))
                drop.setItems(items, text, matches);
            await Promise.all(missing.map(i => this._loadThumb(i)));
        }
        if (this._destroyed || turn !== this._showTurn || drop !== this._drop)
            return;
        drop.setItems(items, text, matches);
        for (const item of items.slice(PRELOAD)) {
            if (this._thumbs.has(item.path))
                continue;
            await this._loadThumb(item);
            if (this._destroyed || turn !== this._showTurn || drop !== this._drop)
                return;
        }
        // Aramalarda biriken, artık görünmeyen küçük resimler
        if (this._thumbs.size > 3 * LIMIT) {
            const keep = new Set([...items, ...this._all.slice(0, LIMIT)].map(i => i.path));
            for (const [path, thumb] of this._thumbs) {
                if (!keep.has(path) && thumb.content)
                    this._thumbs.delete(path);
            }
        }
    }

    async _loadThumb(item) {
        const old = this._thumbs.get(item.path);
        if (old?.time === item.time)
            return;
        let thumb = {time: item.time};
        try {
            const stream = await call(Gio.File.new_for_path(item.path), 'read_async', 'read_finish',
                GLib.PRIORITY_DEFAULT, this._cancellable);
            const [, fullWidth, fullHeight] = await new Promise((resolve, reject) => {
                GdkPixbuf.Pixbuf.get_file_info_async(item.path, this._cancellable, (_s, result) => {
                    try {
                        resolve(GdkPixbuf.Pixbuf.get_file_info_finish(result));
                    } catch (e) {
                        reject(e);
                    }
                });
            });
            // Küçük seçimler büyütülüp bulanıklaşmasın
            const scale = Math.min(1, THUMB.width / fullWidth, THUMB.height / fullHeight);
            const pixbuf = await new Promise((resolve, reject) => {
                GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(stream,
                    Math.max(1, Math.round(fullWidth * scale)), Math.max(1, Math.round(fullHeight * scale)), true,
                    this._cancellable, (_s, result) => {
                        try {
                            resolve(GdkPixbuf.Pixbuf.new_from_stream_finish(result));
                        } catch (e) {
                            reject(e);
                        }
                    });
            });
            stream.close_async(GLib.PRIORITY_DEFAULT, null, null);
            const {width, height} = pixbuf;
            const content = St.ImageContent.new_with_preferred_size(width, height);
            content.set_bytes(pixbuf.read_pixel_bytes(),
                pixbuf.has_alpha ? Cogl.PixelFormat.RGBA_8888 : Cogl.PixelFormat.RGB_888,
                width, height, pixbuf.rowstride);
            thumb = {content, width, height, time: item.time};
        } catch {
            // Yarım yazılmış ya da bozuk dosya: değişince yeniden denenir
        }
        if (!this._destroyed)
            this._thumbs.set(item.path, thumb);
    }

    // ---- kenar

    get _area() {
        return Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
    }

    _syncNub() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        const area = this._area;
        this._nub.set_position(monitor.x, Math.round(area.y + (area.height - NUB.height) / 2));
        this._nub.visible = this._all.length > 0 && !this._drop && !Main.overview.visible &&
            !monitor.inFullscreen;
    }

    _hoverChanged() {
        this._clear('_dwellId');
        if (!this._nub.hover)
            return;
        this._dwellId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, paced(DWELL), () => {
            this._dwellId = 0;
            // Pencere ya da dosya taşırken araya girme
            if (!(global.get_pointer()[2] & BUTTONS))
                this._open();
            return GLib.SOURCE_REMOVE;
        });
        this._helper.start();
    }

    /// peek: yeni çekilen görüntüyü kısa süre kendiliğinden göster
    _open(peek = false) {
        const monitor = Main.layoutManager.primaryMonitor;
        if (this._drop || !monitor || !this._all.length || Main.overview.visible ||
            Main.actionMode !== Shell.ActionMode.NORMAL || peek && monitor.inFullscreen)
            return;
        this._clear('_dwellId');
        const area = this._area;
        this._query = '';
        try {
            this._drop = new ShelfDrop({
                area, peek, searchable: !!this._texts, edge: monitor.x, anchor: area.y + area.height / 2,
                thumb: item => {
                    const thumb = this._thumbs.get(item.path);
                    return thumb?.content ? thumb : null;
                },
                onLayout: (box, cards) => this._helper.send({cmd: 'show', ...box, cards}),
                onClosed: drop => this._closed(drop),
                onQuery: text => {
                    const query = text.length >= MIN_QUERY ? text : '';
                    if (query === this._query)
                        return;
                    this._query = query;
                    this._show();
                },
                onEnter: () => {
                    const [first] = this._drop?.cards ?? [];
                    if (this._query && first)
                        this._launch(first.item.uri);
                },
                onEscape: () => this._close(),
            });
            this._show();
        } catch (e) {
            logError(e, 'Damla: raf açılamadı');
            this._drop?.destroy();
            this._drop = null;
            return;
        }
        this._peek = peek;
        this._visited = false;
        this._outside = 0;
        this._syncNub();
        this._clear('_pollId');
        this._pollId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, POLL, () => this._poll());
    }

    _poll() {
        const [x, y] = global.get_pointer();
        // Yazı yazarken imleç uzaklaşabilir; başka pencereye tıklanınca odak gider, raf kapanır
        const inside = this._drop.contains(x, y) || this._drop.searching;
        this._visited ||= inside;
        this._outside = inside ? 0 : this._outside + POLL;
        const limit = this._peek && !this._visited ? PEEK : GRACE;
        if (this._outside < limit && Main.actionMode === Shell.ActionMode.NORMAL)
            return GLib.SOURCE_CONTINUE;
        this._pollId = 0;
        this._close();
        return GLib.SOURCE_REMOVE;
    }

    _close() {
        this._clear('_pollId');
        this._clear('_dwellId');
        const drop = this._drop;
        this._drop = null;
        if (!drop)
            return;
        this._helper.finish({cmd: 'hide'});
        // Klavye, aramadan önceki pencereye dönsün
        if (drop.searching) {
            global.stage.set_key_focus(null);
            if (this._typedIn?.get_compositor_private())
                this._typedIn.focus(global.get_current_time());
        }
        this._typedIn = null;
        this._closing.add(drop);
        drop.close();
        this._syncNub();
    }

    _closed(drop) {
        this._closing.delete(drop);
        if (this._drop === drop) {
            this._drop = null;
            this._clear('_pollId');
            this._helper.finish({cmd: 'hide'});
        }
        if (!this._destroyed)
            this._syncNub();
    }

    /// Ekran görüntüsü alınmadan hemen önce
    _vanish() {
        if (this._peek && this._drop)
            this._drop.destroy();
        if (this._peek) {
            for (const drop of [...this._closing])
                drop.destroy();
        }
    }

    // ---- yardımcıdan gelenler

    _onMessage({event, x, y, button, by}) {
        const drop = this._drop;
        if (!drop)
            return;
        switch (event) {
        case 'move':
            drop.hover(drop.hit(x, y));
            break;
        case 'leave':
            drop.hover(null);
            break;
        case 'scroll': {
            drop.scroll(by);
            const [px, py] = global.get_pointer();
            drop.hover(drop.hit(px, py));
            break;
        }
        case 'click':
            this._clicked(drop.hit(x, y), button);
            break;
        case 'drag':
            this._close();
            break;
        }
    }

    _clicked(hit, button) {
        if (!hit) {
            this._close();
            return;
        }
        if (button !== 1)
            return;
        const {item, part, blob} = hit;
        if (part === 'copy')
            this._copy(item, blob);
        else if (part === 'trash')
            this._trash(item, blob);
        else if (part === 'folder')
            this._launch(Gio.File.new_for_path(this._all[0].path).get_parent().get_uri());
        else if (part === 'search')
            this._startSearch();
        else if (part === 'clear')
            this._drop.clearSearch();
        else
            this._launch(item.uri);
    }

    _startSearch() {
        if (!this._drop.searching)
            this._typedIn = global.display.focus_window;
        this._drop.focusSearch();
    }

    _launch(uri) {
        this._close();
        try {
            Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
        } catch (e) {
            Main.notifyError(t('Açılamadı'), e.message);
        }
    }

    async _copy(item, card) {
        try {
            const [bytes] = await call(Gio.File.new_for_path(item.path), 'load_bytes_async',
                'load_bytes_finish', this._cancellable);
            St.Clipboard.get_default().set_content(St.ClipboardType.CLIPBOARD, item.type, bytes);
            if (this._drop?.cards.includes(card))
                card.say(t('Kopyalandı'));
        } catch {
            if (this._drop?.cards.includes(card))
                card.say(t('Kopyalanamadı'));
        }
    }

    /// Çöp kutusuna taşır; Dosyalar'dan geri alınabilir.
    async _trash(item, card) {
        try {
            await call(Gio.File.new_for_path(item.path), 'trash_async', 'trash_finish',
                GLib.PRIORITY_DEFAULT, this._cancellable);
            this._all = this._all.filter(i => i.path !== item.path);
            this._texts?.update(this._all);
            if (this._drop)
                this._show();
            this._syncNub();
        } catch {
            if (this._drop?.cards.includes(card))
                card.say(t('Çöpe atılamadı'));
        }
    }
}
