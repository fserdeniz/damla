// gjs -m dil.js : her metnin her dilde karşılığı var mı, {} sayıları tutuyor mu, çevrilmeden kalan ya da artık kullanılmayan var mı
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';
import {LANGUAGES, setLanguage, t} from '../damla@liquidubuntu/i18n.js';

const folder = Gio.File.new_for_uri(import.meta.url).get_parent().get_parent().get_child('damla@liquidubuntu');
const used = new Set(), bare = [];
for (const info of folder.enumerate_children('standard::name', 0, null)) {
    const name = info.get_name();
    if (!name.endsWith('.js') || name === 'i18n.js' || name === 'gtkHelper.js')     // yardımcı süreç: kullanıcıya görünen metni yok
        continue;
    new TextDecoder().decode(GLib.file_get_contents(folder.get_child(name).get_path())[1]).split('\n').forEach((line, n) => {
        const code = line.replace(/(^|\s)\/\/.*$/, '');
        for (const m of code.matchAll(/(?<![\w.])(?:t|mark)\('((?:[^'\\]|\\.)*)'/g))
            used.add(m[1]);
        // İşaretlenmemiş Türkçe metin
        const rest = code.replace(/(?<![\w.])(?:t|mark)\('(?:[^'\\]|\\.)*'/g, '');
        if (/['`][^'`]*[çğıöşüÇĞİÖŞÜ][^'`]*['`]/.test(rest) && !/logError|SHOT_NAME|^\s+'[A-Z][\w ]+': '|replace\(\/|\.replace\(/.test(rest))
            bare.push(`${name}:${n + 1}: ${line.trim()}`);
    });
}
let bad = bare.length;
bare.forEach(b => print('KALDI işaretsiz metin', b));
const holes = s => (s.match(/\{\}/g) ?? []).length;
for (const [code, {words}] of Object.entries(LANGUAGES)) {
    if (!words)
        continue;
    for (const text of used) {
        const all = words[text] === undefined ? [] : [words[text]].flat();
        if (!all.length || all.some(w => !w || holes(w) !== holes(text))) {
            bad++;
            print('KALDI', code, text);
        }
    }
    for (const text of Object.keys(words).filter(k => !used.has(k))) {
        bad++;
        print('KALDI kullanılmıyor', code, text);
    }
}
setLanguage('en');
const same = (a, b) => a === b || (bad++, print('KALDI', a, '≠', b));
same(t('{} sonuç', 1), '1 result');
same(t('{} sonuç', 3), '3 results');
same(t('{} öğe “{}” klasörüne taşınıyor', 2, 'A$&B'), 'Moving 2 items to “A$&B”');
setLanguage('tr');
same(t('%{}', 42), '%42');
setLanguage('xx');      // bilinmeyen kod sistem diline uyar
const system = GLib.get_language_names()[0].startsWith('tr') ? '%42' : '42%';
same(t('%{}', 42), system);
print(`${bad ? 'KALDI' : 'GEÇTİ'} ${used.size} metin, ${bad} sorun`);
System.exit(bad ? 1 : 0);
