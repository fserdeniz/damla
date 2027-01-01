import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const START_DELAY = 1500;       // yeni görüntüden sonra okumaya başlamadan önce (ms)
const GIVE_UP = 90;             // tek görüntünün okunması en çok (sn)
const SNIPPET = 30;             // kartta gösterilen parçanın uzunluğu (harf)

/// Arama için yazıyı sadeleştirir: büyük/küçük harf ve Türkçe harf farkı kalkar (Şifre = sifre).
export const fold = text => text.toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i');

/// Ekran görüntülerinin içindeki yazılar. Okumayı bu bilgisayardaki Tesseract yapar;
/// hiçbir şey dışarı gönderilmez. Sonuçlar yalnızca kullanıcının okuyabildiği bir dosyada durur.
export class TextIndex {
    /// Tesseract kurulu değilse arama hiç gösterilmez.
    static get available() {
        return !!GLib.find_program_in_path('tesseract');
    }

    /// Okunmuş bütün yazıları siler.
    static forget() {
        GLib.unlink(TextIndex.path);
    }

    static get path() {
        return GLib.build_filenamev([GLib.get_user_cache_dir(), 'damla', 'metin.json']);
    }

    constructor(onChanged) {
        this._onChanged = onChanged;
        this._entries = new Map();      // yol → {time, text, folded}
        this._queue = [];
        this._cancellable = new Gio.Cancellable();
        this._folder = GLib.build_filenamev([GLib.get_user_cache_dir(), 'damla']);
        this._file = Gio.File.new_for_path(TextIndex.path);

        const data = GLib.build_filenamev([GLib.get_user_data_dir(), 'damla', 'tessdata']);
        const has = name => GLib.file_test(GLib.build_filenamev([data, `${name}.traineddata`]), GLib.FileTest.EXISTS);
        const languages = ['tur', 'eng'].filter(has);
        this._options = languages.length
            ? ['--tessdata-dir', data, '-l', languages.join('+')] : ['-l', 'eng'];
        this._load();
    }

    destroy() {
        this._cancellable.cancel();
        if (this._startId)
            GLib.source_remove(this._startId);
        this._startId = 0;
        this._process?.force_exit();
        this._destroyed = true;
    }

    /// Henüz okunmamış görüntü sayısı
    get pending() {
        return this._queue.length + (this._process ? 1 : 0);
    }

    _load() {
        try {
            const [, bytes] = this._file.load_contents(null);
            for (const [path, {time, text}] of Object.entries(JSON.parse(new TextDecoder().decode(bytes))))
                this._entries.set(path, {time, text, folded: fold(text)});
        } catch {
            // İlk çalışma ya da bozuk dosya: baştan okunur
        }
    }

    _save() {
        const data = Object.fromEntries([...this._entries].map(([path, {time, text}]) => [path, {time, text}]));
        try {
            GLib.mkdir_with_parents(this._folder, 0o700);
            this._file.replace_contents(new TextEncoder().encode(JSON.stringify(data)), null, false,
                Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        } catch (e) {
            logError(e, 'Damla: yazı dizini kaydedilemedi');
        }
    }

    /// Eldeki görüntüler, yeniden eskiye. Silinenlerin yazısı da silinir, yeniler sıraya girer.
    update(items) {
        const paths = new Set(items.map(i => i.path));
        let removed = false;
        for (const path of [...this._entries.keys()]) {
            if (!paths.has(path)) {
                this._entries.delete(path);
                removed = true;
            }
        }
        if (removed)
            this._save();
        this._queue = items.filter(i => this._entries.get(i.path)?.time !== i.time && i.path !== this._reading);
        if (this._queue.length && !this._process && !this._startId) {
            this._startId = GLib.timeout_add(GLib.PRIORITY_LOW, START_DELAY, () => {
                this._startId = 0;
                this._run();
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    /// Görüntüler teker teker, en düşük öncelikle ve tek çekirdekle okunur.
    async _run() {
        while (this._queue.length && !this._destroyed) {
            const item = this._queue.shift();
            this._reading = item.path;
            const text = await this._read(item.path);
            this._reading = null;
            if (this._destroyed)
                return;
            this._entries.set(item.path, {time: item.time, text, folded: fold(text)});
            this._save();
            this._onChanged();
        }
    }

    _read(path) {
        return new Promise(resolve => {
            let timeoutId = 0;
            try {
                const launcher = new Gio.SubprocessLauncher({
                    flags: Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE,
                });
                launcher.setenv('OMP_THREAD_LIMIT', '1', true);
                const process = launcher.spawnv(['nice', '-n', '19', 'tesseract', path, 'stdout',
                    ...this._options, '--psm', '11']);
                this._process = process;
                timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, GIVE_UP, () => {
                    timeoutId = 0;
                    process.force_exit();
                    return GLib.SOURCE_REMOVE;
                });
                process.communicate_utf8_async(null, this._cancellable, (_p, result) => {
                    if (timeoutId)
                        GLib.source_remove(timeoutId);
                    this._process = null;
                    try {
                        const [, output] = process.communicate_utf8_finish(result);
                        resolve((output ?? '').split('\n').map(l => l.trim()).filter(Boolean).join('\n'));
                    } catch {
                        resolve('');
                    }
                });
            } catch {
                this._process = null;
                resolve('');
            }
        });
    }

    /// Bütün kelimeler geçiyorsa bulunan satırdan bir parça; yoksa null
    match(item, query) {
        const entry = this._entries.get(item.path);
        const words = fold(query).split(/\s+/).filter(Boolean);
        if (!entry || !words.every(w => entry.folded.includes(w)))
            return null;
        // Kelimelerin en çoğunu taşıyan satır
        const lines = entry.text.split('\n');
        const score = line => words.filter(w => fold(line).includes(w)).length;
        const best = lines.reduce((a, b) => score(b) > score(a) ? b : a, lines[0]);
        const at = Math.max(0, ...words.map(w => fold(best).indexOf(w)).filter(i => i >= 0).slice(0, 1));
        const start = best.length <= SNIPPET ? 0 : Math.max(0, Math.min(at - 6, best.length - SNIPPET));
        return `${start > 0 ? '…' : ''}${best.slice(start, start + SNIPPET)}${start + SNIPPET < best.length ? '…' : ''}`;
    }
}
