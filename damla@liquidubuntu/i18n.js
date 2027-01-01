import GLib from 'gi://GLib';

import en from './lang/en.js';

// Kaynaktaki metinler Türkçedir; öteki diller lang/ klasöründeki sözlüklerden okunur.
// Yeni dil eklemek için: lang/xx.js yazıp buraya eklemek yeter.
export const LANGUAGES = {
    tr: {name: 'Türkçe', words: null},
    en: {name: 'English', words: en},
};
const FALLBACK = 'en';

let current = 'tr';

/// Sistemin arayüz dili; sözlüğü yoksa İngilizce
function systemLanguage() {
    const wanted = GLib.get_language_names().map(name => name.split(/[_.@]/)[0]).filter(name => name !== 'C');
    return LANGUAGES[wanted[0]] ? wanted[0] : FALLBACK;
}

/// choice: dil kodu; 'auto' ya da bilinmeyen bir kod sistem diline uyar
export function setLanguage(choice) {
    current = LANGUAGES[choice] ? choice : systemLanguage();
}

export const language = () => current;

/// Metni geçerli dile çevirir ve {} yerlerine sırayla değerleri koyar.
export function t(text, ...values) {
    let found = LANGUAGES[current].words?.[text] ?? text;
    if (Array.isArray(found))
        found = found[values[0] === 1 ? 0 : 1];
    return found.replace(/\{\}/g, () => values.shift());
}

/// Sonradan t() ile çevrilecek metni işaretler.
export const mark = text => text;
