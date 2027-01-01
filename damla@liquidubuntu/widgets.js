import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {language} from './i18n.js';

// Sistem dili İngilizce, Damla Türkçeyse kabuğun adları da Türkçe görünsün.
// Listede olmayan adlar (ağ ve aygıt adları, başka diller) olduğu gibi kalır.
const TURKISH = {
    'Wired': 'Kablolu', 'Mobile': 'Mobil', 'Tethering': 'Bağlantı Paylaşımı',
    'Power Mode': 'Güç Modu', 'Balanced': 'Dengeli', 'Performance': 'Performans',
    'Power Saver': 'Güç Tasarrufu', 'Night Light': 'Gece Işığı', 'Dark Style': 'Koyu Stil',
    'Airplane Mode': 'Uçak Modu', 'Keyboard': 'Klavye Işığı', 'Auto Rotate': 'Otomatik Döndürme',
    'Connected': 'Bağlı', 'Connecting…': 'Bağlanıyor…', 'Disconnected': 'Bağlı değil',
};

/// Kabuğun verdiği ad, Damla'nın diliyle
export const shellName = text => language() !== 'tr' ? text ?? '' :
    TURKISH[text] ?? text?.replace(/^(\d+) Connected$/, '$1 aygıt bağlı') ?? '';

export const label = (style_class, params = {}) => {
    const l = new St.Label({style_class, y_align: Clutter.ActorAlign.CENTER, ...params});
    l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
    return l;
};

export const iconButton = (icon_name, onClick, size = 16) => {
    const button = new St.Button({
        style_class: 'damla-button', y_align: Clutter.ActorAlign.CENTER,
        child: new St.Icon({icon_name, icon_size: size}),
    });
    button.connect('clicked', onClick);
    return button;
};

/// Hızlı ayar düğmesine gerçek bir tıklamanın yaptığını yapar.
export function press(item) {
    if (item.toggle_mode)
        item.checked = !item.checked;
    item.emit('clicked', Clutter.BUTTON_PRIMARY);
}
