// Kullanıcının ayarları. Eklenti açılırken depo açılır, bütün modüller buradan okur;
// değişiklik hemen geçerli olur.

const GAPS = {narrow: 6, normal: 12, wide: 20};
const PACES = {fast: 0.5, normal: 1, calm: 1.7};

let store = null;

export function openSettings(extension) {
    store = extension.getSettings();
}

export function closeSettings() {
    store = null;
}

export const read = key => store.get_value(key).deepUnpack();

export function write(key, value) {
    if (typeof value === 'boolean')
        store.set_boolean(key, value);
    else
        store.set_string(key, value);
}

/// owner.destroy'da unwatch(owner) çağrılmalı
export function watch(key, callback, owner) {
    store.connectObject(`changed::${key}`, callback, owner);
    read(key);      // okunmamış anahtarın değişikliği bildirilmez
}

export const unwatch = owner => store?.disconnectObject(owner);

/// Varsayılanlara dönünce sıfırlananlar; dil ve kayıtlı gruplar yerinde kalır
export const KEYS = ['big-window', 'gap', 'join-windows', 'title-drag', 'window-drops', 'folder-drops', 'clock-drop',
    'shelf', 'shelf-peek', 'shelf-text', 'speed'];

export const isDefault = () => KEYS.every(key => store.get_user_value(key) === null ||
    store.get_value(key).equal(store.get_default_value(key)));

export const resetAll = () => KEYS.forEach(key => store.reset(key));

/// Birleşik pencerelerin arası (px)
export const windowGap = () => GAPS[read('gap')];

/// Üstüne gelince bekleme süresi, seçilen hıza göre (ms)
export const paced = ms => Math.round(ms * PACES[read('speed')]);
