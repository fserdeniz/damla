import {mark} from './i18n.js';

// Pencere düzenleri: yalnızca hesap. Düzen, x ya da y yönünde bölünen bir ağaçtır;
// yapraklar yerlerin sırasıdır.

export const LAYOUTS = ['columns', 'grid', 'main', 'bento'];
const BIG = 1.7;            // büyük pencerenin payı

const split = (dir, kids, weights = kids.map(() => 1)) =>
    kids.length === 1 ? kids[0] : {dir, kids, weights};
const range = (from, to) => Array.from({length: to - from}, (_, i) => from + i);

const TREES = {
    columns: n => split('x', range(0, n)),
    grid(n) {
        if (n === 2)
            return split('y', [0, 1]);
        const columns = Math.ceil(Math.sqrt(n)), rows = [];
        for (let i = 0; i < n; i += columns)
            rows.push(split('x', range(i, Math.min(n, i + columns))));
        return split('y', rows);
    },
    main: n => split('x', [0, split('y', range(1, n))], [BIG, 1]),
    bento(n) {
        if (n === 2)
            return split('x', [1, 0], [1, BIG]);
        const half = Math.ceil(n / 2);
        const top = range(0, half), bottom = range(half, n);
        return split('y', [
            split('x', top, top.map((_, i) => i ? 1 : BIG)),
            split('x', bottom, bottom.map((_, i) => i < bottom.length - 1 ? 1 : BIG)),
        ], [1.3, 1]);
    },
};

const NAMES = {columns: mark('Sütunlar'), grid: mark('Izgara'), main: mark('Biri büyük'), bento: mark('Karışık')};
const PAIR_NAMES = {columns: mark('Yan yana'), grid: mark('Alt alta'), main: mark('Soldaki büyük'), bento: mark('Sağdaki büyük')};
/// Düzenin adı, çevrilmemiş
export const layoutName = (kind, n) => (n === 2 ? PAIR_NAMES : NAMES)[kind];

/// Bir dalın sığabildiği en küçük boy
function least(node, mins, gap) {
    if (typeof node === 'number')
        return mins?.[node] ?? {width: 0, height: 0};
    const all = node.kids.map(k => least(k, mins, gap)), spaces = gap * (all.length - 1);
    const sum = key => all.reduce((t, s) => t + s[key], spaces), max = key => Math.max(...all.map(s => s[key]));
    return node.dir === 'x' ? {width: sum('width'), height: max('height')} : {width: max('width'), height: sum('height')};
}

/// Alanı paylara göre böler; payı en küçük boyundan az kalanlar önce kendi boyunu alır.
function share(total, weights, smallest) {
    const sizes = new Array(weights.length).fill(0), open = new Set(weights.keys());
    let left = total;
    for (let again = true; again && open.size;) {
        again = false;
        const sum = [...open].reduce((t, i) => t + weights[i], 0);
        for (const i of open) {
            if (left * weights[i] / sum < smallest[i]) {
                sizes[i] = smallest[i];
                left -= smallest[i];
                open.delete(i);
                again = true;
                break;
            }
        }
    }
    const sum = [...open].reduce((t, i) => t + weights[i], 0);
    for (const i of open)
        sizes[i] = Math.max(0, left * weights[i] / sum);
    // Hepsi en küçük boyda bile sığmıyorsa orantılı daralır
    const used = sizes.reduce((a, b) => a + b, 0);
    return used > total ? sizes.map(s => s * total / used) : sizes;
}

function place(node, area, mins, gap, out) {
    if (typeof node === 'number') {
        const x = Math.round(area.x), y = Math.round(area.y);
        out[node] = {x, y, width: Math.round(area.x + area.width) - x, height: Math.round(area.y + area.height) - y};
        return out;
    }
    const [pos, size] = node.dir === 'x' ? ['x', 'width'] : ['y', 'height'];
    const sizes = share(area[size] - gap * (node.kids.length - 1), node.weights,
        node.kids.map(k => least(k, mins, gap)[size]));
    let at = area[pos];
    node.kids.forEach((kid, i) => {
        place(kid, {...area, [pos]: at, [size]: sizes[i]}, mins, gap, out);
        at += sizes[i] + gap;
    });
    return out;
}

/// n yerin dikdörtgenleri. Dik duran ekranda yönler yer değiştirir.
/// mins: yer başına bilinen en küçük boy
export function slots(kind, n, area, gap, mins = null) {
    const turn = node => typeof node === 'number' ? node
        : {...node, dir: node.dir === 'x' ? 'y' : 'x', kids: node.kids.map(turn)};
    const tree = TREES[kind](n);
    return place(area.height > area.width ? turn(tree) : tree, area, mins, gap, []);
}

/// En büyük yerin sırası
export function largest(places) {
    const areas = places.map(p => p.width * p.height);
    return areas.indexOf(Math.max(...areas));
}

/// Öndeki pencere en büyük yere geçer, oradaki onun yerine; ötekiler kıpırdamaz.
export function promote(kind, order, places, front) {
    const big = kind === 'main' || kind === 'bento' ? largest(places) : -1, now = order.indexOf(front);
    if (big < 0 || now < 0)
        return order;
    const next = [...order];
    [next[big], next[now]] = [next[now], next[big]];
    return next;
}

/// Birleşik pencerelerin arasını gap yapar: ortak kenarlar yarı yarıya çekilir, ekranın
/// kenarından old kadar içeride duranlar da yeni aralığa uyar. links: [a, b, axis] sıra numaraları
export function respace(rects, links, old, gap, area) {
    const e = rects.map(r => ({l: r.x, r: r.x + r.width, t: r.y, b: r.y + r.height}));
    const moves = new Map();
    const add = (i, side, by) => moves.has(`${i}${side}`) || moves.set(`${i}${side}`, [i, side, by]);
    for (const [a, b, axis] of links) {
        const [near, far] = axis === 'x' ? ['r', 'l'] : ['b', 't'];
        const by = gap - (e[b][far] - e[a][near]), half = Math.trunc(by / 2);
        add(a, near, -half);
        add(b, far, by - half);
    }
    const border = {l: area.x + old, r: area.x + area.width - old, t: area.y + old, b: area.y + area.height - old};
    e.forEach((edge, i) => {
        for (const side of 'lrtb') {
            if (Math.abs(edge[side] - border[side]) <= 2)
                add(i, side, (gap - old) * (side === 'l' || side === 't' ? 1 : -1));
        }
    });
    for (const [i, side, by] of moves.values())
        e[i][side] += by;
    return e.map(({l, r, t, b}) => ({x: l, y: t, width: r - l, height: b - t}));
}

/// Pencereleri yerlere dağıtır: soldaki solda, üstteki üstte kalır, yol en kısa olur.
/// sonuç[yer] = pencere sırası. area verilen dikdörtgenlerin bulunduğu alandır.
export function assign(rects, places, area) {
    const center = r => [(r.x + r.width / 2 - area.x) / area.width, (r.y + r.height / 2 - area.y) / area.height];
    const from = rects.map(center), to = places.map(center);
    // Eşitlikte okuma sırası belirler
    const windows = [...rects.keys()].sort((a, b) => from[a][0] + from[a][1] - from[b][0] - from[b][1] || from[a][0] - from[b][0]);
    const slotsInOrder = [...places.keys()].sort((a, b) => to[a][0] + to[a][1] - to[b][0] - to[b][1] || to[a][0] - to[b][0]);

    const cost = order => {
        let total = 0;
        order.forEach((w, i) => {
            const p = to[slotsInOrder[i]];
            total += (from[w][0] - p[0]) ** 2 + (from[w][1] - p[1]) ** 2;
            for (let j = 0; j < i; j++) {
                const v = order[j], q = to[slotsInOrder[j]];
                for (const axis of [0, 1]) {
                    const before = from[w][axis] - from[v][axis], after = p[axis] - q[axis];
                    if (before * after < 0 && Math.abs(before) > 0.08 && Math.abs(after) > 0.08)
                        total += 1;
                }
            }
        });
        return total;
    };
    // İkişer yer değiştirerek iyileştir; pencere sayısı küçük
    let order = windows, best = cost(order);
    for (let better = true; better;) {
        better = false;
        for (let i = 0; i < order.length; i++) {
            for (let j = i + 1; j < order.length; j++) {
                const next = [...order];
                [next[i], next[j]] = [next[j], next[i]];
                const total = cost(next);
                if (total < best - 1e-3) {
                    [order, best, better] = [next, total, true];
                }
            }
        }
    }
    const result = new Array(places.length);
    slotsInOrder.forEach((p, i) => (result[p] = order[i]));
    return result;
}
