import St from 'gi://St';

import {layoutName, slots} from './arrange.js';
import {t} from './i18n.js';

/// Düzenin küçük resmi; pencere sayısı kadar kutucukla gerçek yerleşimi gösterir.
export function layoutIcon(kind, n, width = 20, height = 15) {
    const icon = new St.Widget({width, height});
    for (const r of slots(kind, n, {x: 0, y: 0, width, height}, 2))
        icon.add_child(new St.Widget({style_class: 'damla-layout-cell', x: r.x, y: r.y, width: Math.max(r.width, 2), height: Math.max(r.height, 2)}));
    icon.accessible_name = t(layoutName(kind, n));
    return icon;
}
