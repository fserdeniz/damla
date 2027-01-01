import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

/// Gio'nun "_async / _finish" çiftini Promise yapar.
export const call = (object, method, finish, ...args) => new Promise((resolve, reject) => {
    object[method](...args, (source, result) => {
        try {
            resolve((source ?? object)[finish](result));
        } catch (e) {
            reject(e);
        }
    });
});

/// Klasörün bütün girdilerinin bilgisi; klasör yoksa boş liste.
export async function listFolder(folder, attributes, cancellable) {
    let files;
    try {
        files = await call(folder, 'enumerate_children_async', 'enumerate_children_finish',
            attributes, Gio.FileQueryInfoFlags.NONE, GLib.PRIORITY_DEFAULT, cancellable);
    } catch (e) {
        if (e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
            return [];
        throw e;
    }
    const all = [];
    for (;;) {
        // Sıra bozulmasın diye bloklar tek tek okunur
        const infos = await call(files, 'next_files_async', 'next_files_finish',
            100, GLib.PRIORITY_DEFAULT, cancellable);
        if (!infos.length)
            break;
        all.push(...infos);
    }
    files.close_async(GLib.PRIORITY_DEFAULT, null, null);
    return all;
}
