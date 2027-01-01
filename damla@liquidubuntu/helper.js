import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';

const IDLE_EXIT = 60;       // işi biten yardımcı bu kadar boşta kalınca kapanır (sn)

/// gtkHelper.js sürecini açar, kapatır ve onunla konuşur. Raf ve klasörler ortak kullanır.
export class Helper {
    constructor(path) {
        this._path = GLib.build_filenamev([path, 'gtkHelper.js']);
        this._cancellable = new Gio.Cancellable();
        this._listeners = [];
        this._running = null;
        this._idleId = 0;
        /// Buradan başlatılan bir sürükleme sürüyor mu
        this.dragging = false;
    }

    listen(callback) {
        this._listeners.push(callback);
    }

    unlisten(callback) {
        this._listeners = this._listeners.filter(l => l !== callback);
    }

    destroy() {
        this._destroyed = true;
        this._cancellable.cancel();
        this._clearIdle();
        this._stop();
        this._listeners = [];
    }

    get process() {
        return this._running?.process ?? null;
    }

    /// İhtiyaç belli olunca önceden açılır ki sırası gelince hazır olsun.
    start() {
        this._clearIdle();
        // Wayland'da pencere konumlanamaz
        if (this._running || Meta.is_wayland_compositor())
            return;
        try {
            const launcher = new Gio.SubprocessLauncher({
                flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE,
            });
            launcher.setenv('GDK_BACKEND', 'x11', true);
            const process = launcher.spawnv(['gjs', '-m', this._path]);
            this._running = {process, input: process.get_stdin_pipe()};
            this._read(this._running, new Gio.DataInputStream({base_stream: process.get_stdout_pipe()}));
        } catch (e) {
            logError(e, 'Damla: yardımcı başlatılamadı');
            this._running = null;
        }
    }

    send(message) {
        this.start();
        this._write(message);
    }

    /// İş bitti; yardımcı çalışmıyorsa açılmaz.
    finish(message) {
        this._write(message);
        this._clearIdle();
        if (!this._running)
            return;
        this._idleId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, IDLE_EXIT, () => {
            if (this.dragging)
                return GLib.SOURCE_CONTINUE;
            this._idleId = 0;
            this._stop();
            return GLib.SOURCE_REMOVE;
        });
    }

    _write(message) {
        try {
            this._running?.input.write_all(`${JSON.stringify(message)}\n`, null);
        } catch {
            this._running = null;
        }
    }

    _clearIdle() {
        if (this._idleId)
            GLib.source_remove(this._idleId);
        this._idleId = 0;
    }

    /// Girdisi kapanan yardımcı kendiliğinden çıkar.
    _stop() {
        const running = this._running;
        this._running = null;
        try {
            running?.input.close(null);
        } catch {}
    }

    _read(running, stream) {
        stream.read_line_async(GLib.PRIORITY_DEFAULT, this._cancellable, (_s, result) => {
            let line = null;
            try {
                [line] = stream.read_line_finish_utf8(result);
            } catch {}
            if (this._destroyed)
                return;
            if (line === null) {
                // Yardımcı kapandı; gerekirse yeniden açılır
                if (this._running === running) {
                    this._running = null;
                    this.dragging = false;
                }
                return;
            }
            try {
                const message = JSON.parse(line);
                if (message.event === 'drag')
                    this.dragging = true;
                else if (message.event === 'dragend')
                    this.dragging = false;
                for (const callback of this._listeners)
                    callback(message);
            } catch (e) {
                logError(e, 'Damla: yardımcı');
            }
            this._read(running, stream);
        });
    }
}
