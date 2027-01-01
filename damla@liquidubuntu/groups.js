import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {call} from './files.js';
import {t} from './i18n.js';
import {read, windowGap, write} from './settings.js';

const POLL = 150;           // yeni pencerelere bakma aralığı (ms)
const PATIENCE = 25000;     // bir uygulamanın penceresi en çok bu kadar beklenir (ms)
const CALM = 350;           // pencere göründükten sonra yerleştirmeden önce (ms)
const RECHECK = 1100;       // uygulama boyunu sonradan değiştirdiyse düzeltmek için (ms)
const FILES = 'org.gnome.Nautilus.desktop';

const isMaximized = w => w.maximized_horizontally || w.maximized_vertically;
const appOf = window => Shell.WindowTracker.get_default().get_window_app(window);
const lookup = id => Shell.AppSystem.get_default().lookup_app(id);

/// Dosyalar'ın pencerelerinde açık olan klasörler: pencere yolu → adres
async function openFolders() {
    if (!lookup(FILES)?.get_n_windows())
        return new Map();
    try {
        const reply = await call(Gio.DBus.session, 'call', 'call_finish',
            'org.freedesktop.FileManager1', '/org/freedesktop/FileManager1', 'org.freedesktop.DBus.Properties', 'Get',
            new GLib.Variant('(ss)', ['org.freedesktop.FileManager1', 'OpenWindowsWithLocations']),
            null, Gio.DBusCallFlags.NO_AUTO_START, 1500, null);
        const [windows] = reply.recursiveUnpack();
        return new Map(Object.entries(windows).map(([path, uris]) => [path, uris[0]]));
    } catch {
        return new Map();       // başka bir dosya yöneticisi kullanılıyor olabilir
    }
}

/// Adıyla saklanan pencere grupları: hangi uygulamalar, nerede, hangileri camla birleşik.
/// Yerler çalışma alanına oranla durur; ekran ya da aralık değişse de grup sığar.
export class Groups {
    constructor(bonds, arranger) {
        this._bonds = bonds;
        this._arranger = arranger;
        this._names = new Map();    // pencere kimliği → son kaydedildiği ya da açıldığı ad
        this._job = null;           // sürmekte olan açılış
    }

    destroy() {
        this._stop();
    }

    /// [{name, windows: [{app, uri, monitor, l, t, r, b, max}], links: [[i, j, axis]]}]
    get list() {
        try {
            return JSON.parse(read('groups')).filter(g => typeof g.name === 'string' && g.windows.length);
        } catch {
            return [];
        }
    }

    _store(list) {
        write('groups', JSON.stringify(list));
    }

    find(name) {
        return this.list.find(g => g.name === name) ?? null;
    }

    get opening() {
        return this._job?.group.name ?? null;
    }

    /// Kaydedilecek pencereler: öndeki pencere birleşikse grubu, değilse ana ekrandakiler
    current() {
        const focus = global.display.focus_window, joined = focus ? this._bonds.group(focus) : [];
        return this.savable(joined.length > 1 ? joined : this._arranger.windows());
    }

    /// Uygulaması yeniden açılabilecek olanlar, alttan üste
    savable(windows) {
        return global.display.sort_windows_by_stacking(windows.filter(w => !w.minimized && !w.is_fullscreen() &&
            appOf(w) && !appOf(w).is_window_backed()));
    }

    icons(group) {
        return group.windows.map(w => lookup(w.app)?.get_icon() ?? new Gio.ThemedIcon({name: 'application-x-executable'}));
    }

    /// Pencerelerin hepsi aynı gruptansa onun adı, değilse uygulamaların adları
    suggest(windows) {
        const [name, ...others] = new Set(windows.map(w => this._names.get(w.get_id())));
        if (name && !others.length && this.find(name))
            return name;
        return [...new Set(windows.map(w => appOf(w).get_name()))].slice(0, 2).join(' + ').slice(0, 40);
    }

    /// Aynı adda grup varsa yerine geçer.
    async save(name, windows) {
        const gap = windowGap();
        const items = windows.map(window => {
            const monitor = window.get_monitor(), work = Main.layoutManager.getWorkAreaForMonitor(monitor);
            const {x, y, width, height} = window.get_frame_rect();
            // Pencereler aralığın yarısı kadar şişirilirse aralık hesaptan düşer
            const across = v => (v - work.x - gap) / (work.width - gap), down = v => (v - work.y - gap) / (work.height - gap);
            return {
                app: appOf(window).get_id(), monitor, l: across(x), t: down(y), r: across(x + width + gap), b: down(y + height + gap),
                ...isMaximized(window) ? {max: window.get_maximized()} : {},
            };
        });
        const links = this._bonds.links.filter(l => windows.includes(l.a) && windows.includes(l.b))
            .map(l => [windows.indexOf(l.a), windows.indexOf(l.b), l.axis]);
        const paths = windows.map(w => w.get_gtk_window_object_path());
        windows.forEach(w => this._names.set(w.get_id(), name));

        const folders = items.some(i => i.app === FILES) ? await openFolders() : new Map();
        items.forEach((item, i) => {
            if (item.app === FILES && folders.has(paths[i]))
                item.uri = folders.get(paths[i]);
        });
        const group = {name, windows: items, links}, {list} = this;
        const at = list.findIndex(g => g.name === name);
        if (at < 0)
            list.push(group);
        else
            list[at] = group;
        this._store(list);
    }

    rename(from, to) {
        const {list} = this;
        list.find(g => g.name === from).name = to;
        for (const [id, name] of this._names) {
            if (name === from)
                this._names.set(id, to);
        }
        this._store(list);
    }

    remove(name) {
        if (this.opening === name)
            this._stop();
        this._store(this.list.filter(g => g.name !== name));
    }

    // ---- Açma: açık pencereler hemen yerine gider, kalan uygulamalar açıldıkça katılır

    async open(name) {
        const group = this.find(name);
        if (!group)
            return;
        this._stop();
        const known = new Set(global.get_window_actors().map(a => a.metaWindow.get_id()));
        const job = this._job = {group, known, seen: new Map(), late: [], seats: group.windows.map(() => null), waits: new Map(), failed: new Set()};
        const folders = await openFolders();
        if (this._job !== job)
            return;
        group.windows.forEach((item, i) => (job.seats[i] = this._pick(job, item, folders)));
        if (job.seats.some(w => w))
            this._place(job, true);
        else
            this._arranger.forget();
        if (this._step(job))
            job.pollId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, POLL, () => this._step(job) ? GLib.SOURCE_CONTINUE : GLib.SOURCE_REMOVE);
    }

    _stop() {
        const job = this._job;
        this._job = null;
        if (job?.pollId)
            GLib.source_remove(job.pollId);
        if (this._recheckId)
            GLib.source_remove(this._recheckId);
        this._recheckId = 0;
    }

    _usable(job, window) {
        return window.get_window_type() === Meta.WindowType.NORMAL && !window.skip_taskbar && !window.is_override_redirect() &&
            window.allows_move() && !!window.get_compositor_private() && !job.seats.includes(window);
    }

    /// Öğeye uyan açık pencere; birkaç tane varsa yerine en yakın olan
    _pick(job, item, folders) {
        const workspace = global.workspace_manager.get_active_workspace(), to = this._rect(item);
        const far = w => {
            const r = w.get_frame_rect();
            return (w.located_on_workspace(workspace) ? 0 : 1e5) + (w.minimized ? 1e4 : 0) +
                Math.hypot(r.x + r.width / 2 - to.x - to.width / 2, r.y + r.height / 2 - to.y - to.height / 2);
        };
        // Başka klasör gösteren Dosyalar penceresi alınmaz, istenen klasör yeni pencerede açılır
        return (lookup(item.app)?.get_windows() ?? [])
            .filter(w => this._usable(job, w) && (!item.uri || folders.get(w.get_gtk_window_object_path()) === item.uri))
            .sort((a, b) => far(a) - far(b))[0] ?? null;
    }

    _rect({monitor, l, t: top, r, b}) {
        const at = monitor < Main.layoutManager.monitors.length ? monitor : Main.layoutManager.primaryIndex;
        const work = Main.layoutManager.getWorkAreaForMonitor(at), gap = windowGap();
        const across = v => Math.round(work.x + gap + v * (work.width - gap)), down = v => Math.round(work.y + gap + v * (work.height - gap));
        return {x: across(l), y: down(top), width: across(r) - across(l) - gap, height: down(b) - down(top) - gap};
    }

    _place(job, first = false) {
        const {group, seats} = job;
        const entries = group.windows.map((item, i) => ({window: seats[i], rect: this._rect(item), maximized: item.max ?? 0}));
        seats.forEach(w => w && this._names.set(w.get_id(), group.name));
        this._arranger.restore(entries.filter(e => e.window),
            group.links.filter(([i, j]) => seats[i] && seats[j]).map(([i, j, axis]) => [seats[i], seats[j], axis]), first);
    }

    /// false: iş bitti
    _step(job) {
        if (this._job !== job)
            return false;
        const time = GLib.get_monotonic_time() / 1000, {group, seats} = job;
        // Açılırken kapatılan pencere beklenmez
        seats.forEach((w, i) => {
            if (w && !w.get_compositor_private()) {
                seats[i] = null;
                job.failed.add(i);
            }
        });
        let arrived = false;
        group.windows.forEach((item, i) => {
            if (seats[i] || job.failed.has(i))
                return;
            const window = lookup(item.app)?.get_windows().find(w => !job.known.has(w.get_id()) && this._usable(job, w));
            if (window) {
                const id = window.get_id();
                if (!job.seen.has(id))
                    job.seen.set(id, time);
                if (time - job.seen.get(id) < CALM)
                    return;
                seats[i] = window;
                job.late.push(i);
                job.waits.delete(item.app);
                arrived = true;
                return;
            }
            // Aynı uygulamanın pencereleri sırayla istenir; yoksa hangisinin hangisi olduğu karışır
            const wait = job.waits.get(item.app);
            if (!wait) {
                if (this._launch(item))
                    job.waits.set(item.app, {i, since: time});
                else
                    job.failed.add(i);
            } else if (wait.i === i && time - wait.since > PATIENCE) {
                job.waits.delete(item.app);
                job.failed.add(i);
            }
        });
        if (arrived)
            this._place(job);
        if (seats.some((w, i) => !w && !job.failed.has(i)))
            return true;
        job.pollId = 0;
        this._finish(job);
        return false;
    }

    _launch({app: id, uri}) {
        const app = lookup(id);
        try {
            if (app && uri)
                app.app_info.launch_uris([uri], global.create_app_launch_context(global.get_current_time(), -1));
            else if (app && !app.get_n_windows())
                app.launch(0, -1, Shell.AppLaunchGpu.APP_PREF);
            else if (app?.can_open_new_window())
                app.open_new_window(-1);
            else
                return false;
            return true;
        } catch (e) {
            logError(e, `Damla: ${id} açılamadı`);
            return false;
        }
    }

    _finish(job) {
        const missing = [...new Set([...job.failed].map(i => lookup(job.group.windows[i].app)?.get_name() ?? job.group.windows[i].app))];
        if (missing.length)
            Main.notify(t('“{}” eksik açıldı', job.group.name), t('Gelmeyen: {}', missing.join(', ')));
        const last = job.seats.findLast(w => w);
        if (job.late.length && last && (!global.display.focus_window || job.seats.includes(global.display.focus_window)))
            last.activate(global.get_current_time());
        if (!job.late.length) {
            this._job = null;
            return;
        }
        // Bazı uygulamalar açıldıktan sonra kendi eski boyuna döner
        this._recheckId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, RECHECK, () => {
            this._recheckId = 0;
            this._job = null;
            const moved = job.late.some(i => {
                const item = job.group.windows[i], window = job.seats[i], to = this._rect(item);
                if (!window?.get_compositor_private() || window.minimized || item.max)
                    return false;
                const r = window.get_frame_rect();
                return Math.abs(r.x - to.x) > 40 || Math.abs(r.y - to.y) > 40 || isMaximized(window);
            });
            if (moved && !this._bonds.grabbed && job.seats.every(w => !w || w.get_compositor_private()))
                this._place(job);
            return GLib.SOURCE_REMOVE;
        });
    }
}
