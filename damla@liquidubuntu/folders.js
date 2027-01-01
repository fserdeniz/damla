import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {call, listFolder} from './files.js';
import {FolderDrop} from './folderDrop.js';
import {mark, t} from './i18n.js';
import {read} from './settings.js';

const ENTER = 450;          // klasörün üstünde bekleme (ms)
const GRACE = 300;          // imleç ayrılınca kapanma payı (ms)
const HANDOVER = 800;       // bırakılan dosya teslim alınana kadar yardımcı pencere kalır (ms)
const POSITION = 'metadata::nautilus-icon-position';
const ATTRIBUTES = 'standard::name,standard::display-name,standard::type,standard::is-hidden,' +
    `standard::symbolic-icon,access::can-write,${POSITION}`;

// Ubuntu'nun masaüstü simgeleri programının ölçüleri (ding, enums.js ve desktopGrid.js)
const DING_WIDTH = {tiny: 70, small: 90, standard: 120, large: 130};
const DING_HEIGHT = {tiny: 80, small: 90, standard: 106, large: 138};
const DING_SPACING = 2;

const PLACES = ['DESKTOP', 'DOCUMENTS', 'DOWNLOAD', 'PICTURES', 'MUSIC', 'VIDEOS'];

/// Bilgisi okunmuş bir girdiyi sütunlarda kullanılan klasöre çevirir.
const toFolder = (file, info, name = info.get_display_name()) => ({
    path: file.get_path() ?? file.get_uri(), uri: file.get_uri(), file, name,
    gicon: info.get_symbolic_icon() ?? new Gio.ThemedIcon({name: 'folder-symbolic'}),
    writable: info.get_attribute_boolean('access::can-write'),
});

/// Elde dosya varken masaüstü klasörlerinin ve dock'taki Dosyalar'ın içine girer.
/// Dosyaları Dosyalar'ın (Nautilus) kendi servisi taşır: çakışmayı o sorar, geri almayı o bilir.
export class Folders {
    /// docks: o anki dock'ları veren işlev
    constructor(helper, docks) {
        this._helper = helper;
        this._docks = docks;
        this._closing = new Set();
        helper.listen(message => {
            if (message.event === 'drop')
                this._dropped(message);
        });
    }

    destroy() {
        this.end();
        this._drop?.destroy();
        for (const drop of [...this._closing])
            drop.destroy();
        if (this._releaseId)
            GLib.source_remove(this._releaseId);
        this._releaseId = 0;
    }

    get drop() {
        return this._drop ?? null;
    }

    // ---- sürükleme boyunca

    begin() {
        if (!read('folder-drops'))
            return;
        this._cancellable = new Gio.Cancellable();
        this._lists = new Map();
        this._desktop = [];
        this._from = undefined;
        this._dwell = {key: null, time: 0, done: false};
        this._outside = 0;
        this._start = global.get_pointer().slice(0, 2);
        this._readDesktop(this._cancellable).catch(e => this._complain(e));
    }

    /// Sürükleme bitti. Yardımcı pencere hemen kapanmaz: dosya hâlâ teslim ediliyor olabilir.
    end() {
        this._cancellable?.cancel();
        this._cancellable = null;
        this.close();
    }

    _complain(e) {
        if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
            logError(e, 'Damla: klasörler');
    }

    /// Her yoklamada çağrılır; imleç bir klasör ya da sütun üstündeyse true.
    tick(x, y, elapsed) {
        if (!this._cancellable)
            return false;
        const drop = this._drop;
        if (drop) {
            const hit = drop.hit(x, y);
            drop.hover(hit);
            drop.nudge(hit, y);
            if (hit) {
                this._outside = 0;
                const {column, folder, index} = hit;
                if (index >= 0 && column.opened !== folder && this._waited(folder.path, elapsed))
                    this._enter(column, folder);
                else if (index < 0)
                    this._waited(null, elapsed);
                return true;
            }
            this._outside = drop.contains(x, y) ? 0 : this._outside + elapsed;
            if (this._outside >= GRACE)
                this.close();
        }
        const icon = this._desktopFolderAt(x, y);
        if (icon && this._from?.path !== icon.path) {
            if (this._waited(icon.path, elapsed) && this._openPath !== icon.path)
                this._openDesktop(icon);
            return true;
        }
        this._waited(null, elapsed);
        return !!this._drop && this._outside === 0;
    }

    /// Aynı klasörde bekleme süresi şimdi mi doldu
    _waited(key, elapsed) {
        if (this._dwell.key !== key)
            this._dwell = {key, time: 0, done: false};
        this._dwell.time += elapsed;
        if (key === null || this._dwell.done || this._dwell.time < ENTER)
            return false;
        this._dwell.done = true;
        return true;
    }

    // ---- klasörler

    _children(folder) {
        if (!this._lists.has(folder.path)) {
            const list = listFolder(folder.file, ATTRIBUTES, this._cancellable).then(infos => infos
                .filter(i => i.get_file_type() === Gio.FileType.DIRECTORY && !i.get_is_hidden())
                .map(i => toFolder(folder.file.get_child(i.get_name()), i))
                .sort((a, b) => a.name.localeCompare(b.name, undefined, {numeric: true})));
            this._lists.set(folder.path, list);
        }
        return this._lists.get(folder.path);
    }

    /// Satırda beklenince: alt klasörü varsa yeni sütun
    async _enter(column, folder) {
        const {_drop: drop, _dwell: dwell} = this;
        let children = [];
        try {
            children = await this._children(folder);
        } catch (e) {
            this._complain(e);
        }
        // Okurken imleç başka satıra geçtiyse vazgeç
        if (drop !== this._drop || !this._cancellable || dwell !== this._dwell || !drop.columns.includes(column))
            return;
        if (children.length)
            drop.add(folder, children, column);
        else
            drop.truncate(column);
    }

    async _openDesktop(icon) {
        const dwell = this._dwell;
        let children = [];
        try {
            children = await this._children(icon);
        } catch (e) {
            this._complain(e);
        }
        // Alt klasörü olmayana zaten doğrudan bırakılır
        if (!children.length || !this._cancellable || dwell !== this._dwell)
            return;
        this._open(icon, children, icon.rect, false);
    }

    /// Dock'taki Dosyalar: ev klasörü, bilinen klasörler ve yer imleri.
    /// beside: pencere kartlarının kapladığı alan; sütun onun yanına açılır
    async openPlaces(anchor, beside = null) {
        const cancellable = this._cancellable;
        if (!cancellable)
            return;
        const places = await this._places(cancellable);
        if (!places.length || cancellable !== this._cancellable || !cancellable || this._openPath === 'yerler')
            return;
        const folder = {
            path: 'yerler', uri: null, name: t('Klasörler'), writable: false,
            gicon: new Gio.ThemedIcon({name: 'folder-symbolic'}),
        };
        this._open(folder, places, anchor, true, beside);
    }

    async _places(cancellable) {
        const files = [Gio.File.new_for_path(GLib.get_home_dir())];
        for (const name of PLACES) {
            const path = GLib.get_user_special_dir(GLib.UserDirectory[`DIRECTORY_${name}`]);
            if (path)
                files.push(Gio.File.new_for_path(path));
        }
        const names = new Map([[files[0].get_uri(), t('Ev')]]);
        try {
            const [bytes] = await call(Gio.File.new_for_path(
                GLib.build_filenamev([GLib.get_user_config_dir(), 'gtk-3.0', 'bookmarks'])),
            'load_bytes_async', 'load_bytes_finish', cancellable);
            for (const row of new TextDecoder().decode(bytes.get_data()).split('\n')) {
                const [uri, ...name] = row.trim().split(' ');
                // Ağdaki yerler sürükleme sırasında beklemeye yol açar
                if (!uri.startsWith('file://'))
                    continue;
                const file = Gio.File.new_for_uri(uri);
                files.push(file);
                if (name.length)
                    names.set(file.get_uri(), name.join(' '));
            }
        } catch {
            // Yer imi dosyası yok
        }
        const seen = new Set();
        const unique = files.filter(f => !seen.has(f.get_uri()) && seen.add(f.get_uri()));
        const places = await Promise.all(unique.map(async file => {
            try {
                const info = await call(file, 'query_info_async', 'query_info_finish',
                    ATTRIBUTES, Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable);
                return info.get_file_type() === Gio.FileType.DIRECTORY
                    ? toFolder(file, info, names.get(file.get_uri())) : null;
            } catch {
                return null;
            }
        }));
        return places.filter(Boolean);
    }

    /// Ekranın sütunlara kalan alt sınırı: dock'un altında kalan satıra dosya bırakılamaz.
    _floor(monitor, index) {
        const docks = this._docks().filter(d => d.monitorIndex === index && d.isHorizontal);
        return monitor.y + monitor.height - Math.max(0, ...docks.map(d => Math.max(d.height, d.dash.height)));
    }

    _open(folder, children, anchor, above, beside = null) {
        this.close();
        const index = this._monitorAt(anchor.x + anchor.width / 2, anchor.y + anchor.height / 2);
        const m = Main.layoutManager.monitors[index];
        const top = index === Main.layoutManager.primaryIndex ? Main.panel.height : 0;
        // Dock'tan açılan sütunlar dock'un üstüne binmesin
        const bottom = above ? anchor.y - 12 : this._floor(m, index);
        const area = {x: m.x, y: m.y + top, width: m.width, height: bottom - m.y - top};
        let place = anchor;
        if (beside) {
            // Kartların girdi alanı yardımcı pencereyi örter; sütun tamamen dışında açılmalı
            const width = 260;
            if (beside.x + beside.width + width < area.x + area.width)
                place = {...anchor, x: beside.x + beside.width, width};
            else if (beside.x - width > area.x)
                place = {...anchor, x: beside.x - width, width};
            else
                return;
        }
        if (this._releaseId)
            GLib.source_remove(this._releaseId);
        this._releaseId = 0;
        this._openPath = folder.path;
        this._outside = 0;
        this._drop = new FolderDrop({
            area, above, anchor: place, icon: anchor,
            onZones: (box, zones) => this._helper.send({cmd: 'catch', ...box, zones}),
            onClosed: drop => this._closed(drop),
        });
        if (!this._drop.add(folder, children))
            this._drop.destroy();
    }

    close() {
        const drop = this._drop;
        this._drop = null;
        this._openPath = null;
        if (!drop)
            return;
        this._closing.add(drop);
        drop.close();
        if (!this._releaseId) {
            this._releaseId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HANDOVER, () => {
                this._releaseId = 0;
                this._helper.finish({cmd: 'uncatch'});
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _closed(drop) {
        this._closing.delete(drop);
        if (this._drop === drop) {
            this._drop = null;
            this._openPath = null;
            this._helper.finish({cmd: 'uncatch'});
        }
    }

    // ---- masaüstü simgeleri

    _monitorAt(x, y) {
        const found = Main.layoutManager.monitors.findIndex(m =>
            x >= m.x && x < m.x + m.width && y >= m.y && y < m.y + m.height);
        return found < 0 ? Main.layoutManager.primaryIndex : found;
    }

    /// Masaüstündeki klasörlerin ekrandaki yerleri. Simge programı yerini dosyanın bilgisine
    /// yazar; hangi hücreye düştüğü onun ızgara hesabıyla bulunur.
    async _readDesktop(cancellable) {
        const manager = Main.extensionManager;
        const ding = manager.getUuids().filter(u => u.startsWith('ding@')).map(u => manager.lookup(u))
            .find(e => e?.stateObj?.data?.visibleArea);
        const path = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP);
        const schema = Gio.SettingsSchemaSource.get_default().lookup('org.gnome.shell.extensions.ding', true);
        if (!ding || !path || !schema)
            return;
        const size = new Gio.Settings({settings_schema: schema}).get_string('icon-size');
        const workspace = global.workspace_manager.get_active_workspace();
        const grids = Main.layoutManager.monitors.map((_m, i) => {
            const g = ding.stateObj.data.visibleArea.getMonitorGeometry(workspace, i);
            const width = g.width - g.marginLeft - g.marginRight, height = g.height - g.marginTop - g.marginBottom;
            const columns = Math.floor(width / (DING_WIDTH[size] + 4 * DING_SPACING));
            const rows = Math.floor(height / (DING_HEIGHT[size] + 4 * DING_SPACING));
            return {x: g.x + g.marginLeft, y: g.y + g.marginTop, width, height, columns, rows, scale: g.scale};
        });
        // Büyütülmüş ekranda simge programının ölçüleri başka hesaplanır
        if (!DING_WIDTH[size] || grids.some(g => g.scale !== 1))
            return;

        const desktop = Gio.File.new_for_path(path), home = Gio.File.new_for_path(GLib.get_home_dir());
        const found = (await listFolder(desktop, ATTRIBUTES, cancellable))
            .filter(i => !i.get_is_hidden()).map(info => [desktop.get_child(info.get_name()), info]);
        found.push([home, await call(home, 'query_info_async', 'query_info_finish',
            ATTRIBUTES, Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable)]);

        const cells = new Map();
        for (const [file, info] of found) {
            const [px, py] = (info.get_attribute_as_string(POSITION) ?? '').split(',').map(Number);
            const grid = Number.isFinite(px) && Number.isFinite(py) && grids.find(g =>
                px >= g.x && px < g.x + g.width && py >= g.y && py < g.y + g.height);
            if (!grid)
                continue;
            const width = Math.floor(grid.width / grid.columns), height = Math.floor(grid.height / grid.rows);
            const column = Math.min(grid.columns - 1, Math.floor((px - grid.x) / width));
            const row = Math.min(grid.rows - 1, Math.floor((py - grid.y) / height));
            const rect = {
                x: grid.x + Math.floor(grid.width * column / grid.columns),
                y: grid.y + Math.floor(grid.height * row / grid.rows), width, height,
            };
            const key = `${rect.x},${rect.y}`;
            cells.set(key, [...cells.get(key) ?? [], {file, info, rect}]);
        }
        if (cancellable.is_cancelled())
            return;
        // Aynı hücreye yazılmış iki simgeden birini program başka yere koyar; hangisi bilinmez
        const sure = [...cells.values()].filter(c => c.length === 1).map(([c]) => c);
        this._desktop = sure.filter(({info}) => info.get_file_type() === Gio.FileType.DIRECTORY)
            .map(({file, info, rect}) => ({...toFolder(file, info), rect}));
        // Sürüklenen klasörün kendisi açılmasın
        this._from = this._folderIn(...this._start);
    }

    _folderIn(x, y) {
        return this._desktop.find(({rect: r}) =>
            x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height) ?? null;
    }

    _desktopFolderAt(x, y) {
        const folder = this._folderIn(x, y);
        return folder && this._desktopShown(x, y) ? folder : null;
    }

    /// Noktanın üstünde pencere yok, masaüstü simgeleri görünüyor mu?
    _desktopShown(x, y) {
        for (const actor of global.get_window_actors().reverse()) {
            const window = actor.meta_window;
            if (!actor.visible || window.is_override_redirect() || window.minimized)
                continue;
            const r = window.get_frame_rect();
            if (x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height)
                return window.get_window_type() === Meta.WindowType.DESKTOP;
        }
        return false;
    }

    // ---- bırakma

    async _dropped({uris, target, move}) {
        const files = uris.filter(u => !/^https?:/.test(u));
        const destination = Gio.File.new_for_uri(target);
        const sources = files.filter(u => !(move && Gio.File.new_for_uri(u).get_parent()?.equal(destination)));
        if (!files.length) {
            Main.notifyError(t('Klasöre konulamadı'), t('Yalnızca dosya ve klasörler bırakılabilir.'));
            return;
        }
        if (!sources.length)
            return;     // zaten orada
        try {
            // Başka diske taşıma yerine kopyalama: Dosyalar da böyle yapar
            const moving = move && await this._sameDisk(sources[0], destination);
            await call(Gio.DBus.session, 'call', 'call_finish',
                'org.gnome.Nautilus', '/org/gnome/Nautilus/FileOperations2', 'org.gnome.Nautilus.FileOperations2',
                moving ? 'MoveURIs' : 'CopyURIs', 
                new GLib.Variant('(assa{sv})', [sources, target, {}]),
                null, Gio.DBusCallFlags.NONE, -1, null);
            const name = destination.get_basename();
            const text = sources.length > 1
                ? t(moving ? mark('{} öğe “{}” klasörüne taşınıyor') : mark('{} öğe “{}” klasörüne kopyalanıyor'), sources.length, name)
                : t(moving ? mark('“{}” klasörüne taşınıyor') : mark('“{}” klasörüne kopyalanıyor'), name);
            Main.osdWindowManager.show(-1, new Gio.ThemedIcon({name: 'folder-symbolic'}), text);
        } catch (e) {
            Main.notifyError(t('Klasöre konulamadı'), e.message);
        }
    }

    async _sameDisk(uri, destination) {
        const disk = async file => (await call(file, 'query_info_async', 'query_info_finish',
            'id::filesystem', Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, null))
            .get_attribute_string('id::filesystem');
        try {
            const [a, b] = await Promise.all([disk(Gio.File.new_for_uri(uri)), disk(destination)]);
            return a === b;
        } catch {
            return false;
        }
    }
}
