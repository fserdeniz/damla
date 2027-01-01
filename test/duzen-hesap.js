// gjs -m duzen-hesap.js : düzen hesabı 2-9 pencere, yatay/dik ekran, küçülemeyen pencere
import System from 'system';
import {slots, assign, largest, promote, respace, LAYOUTS} from '../damla@liquidubuntu/arrange.js';

let bad = 0, count = 0;
const areas = [{x: 12, y: 44, width: 2536, height: 1384}, {x: 2572, y: 12, width: 1000, height: 1800}];
const apart = (p, q) => p.x + p.width <= q.x - 10 || q.x + q.width <= p.x - 10 ||
    p.y + p.height <= q.y - 10 || q.y + q.height <= p.y - 10;
for (const kind of LAYOUTS) {
    for (let n = 2; n <= 9; n++) {
        for (const a of areas) {
            const large = Array.from({length: n}, (_, i) => i === 1 ? {width: 500, height: 300} : {width: 50, height: 50});
            for (const mins of [null, large]) {
                const s = slots(kind, n, a, 12, mins);
                const checks = {
                    icinde: s.length === n && s.every(r => r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width &&
                        r.y + r.height <= a.y + a.height && r.width > 0 && r.height > 0),
                    ayrik: s.every((p, i) => s.every((q, j) => i === j || apart(p, q))),
                    dolu: s.reduce((t, r) => t + r.width * r.height, 0) / (a.width * a.height) > 0.9,
                    enkucuk: !mins || s[1].width >= 499 && s[1].height >= 299,
                    yerinde: assign(s, s, a).every((w, i) => w === i),
                };
                count++;
                const failed = Object.keys(checks).filter(c => !checks[c]);
                if (failed.length) {
                    bad++;
                    print('KALDI', kind, n, a.width, !!mins, failed.join(), JSON.stringify(s));
                }
            }
        }
    }
}
// Düzenden düzene geçerken soldaki solda, üstteki üstte kalmalı; gidip dönünce herkes yerinde olmalı
const middle = r => [r.x + r.width / 2, r.y + r.height / 2];
for (const a of areas) {
    for (let n = 2; n <= 9; n++) {
        for (const from of LAYOUTS) {
            for (const to of LAYOUTS) {
                const s = slots(from, n, a, 12), t = slots(to, n, a, 12), order = assign(s, t, a);
                const back = assign(order.map(w => w).reduce((all, w, p) => ((all[w] = t[p]), all), []), s, a);
                let swapped = 0;
                if (n === 2 && from !== 'grid' && to !== 'grid')
                    order.forEach((w, p) => order.forEach((v, q) => {
                        const axis = a.width > a.height ? 0 : 1;
                        swapped += (middle(s[w])[axis] - middle(s[v])[axis]) * (middle(t[p])[axis] - middle(t[q])[axis]) < 0;
                    }));
                count++;
                if (swapped || new Set(order).size !== n || n <= 3 && back.some((w, p) => w !== p)) {
                    bad++;
                    print('KALDI geçiş', from, to, n, a.width, swapped, order.join(), back.join());
                }
            }
        }
    }
}
// Öndeki büyüsün: yalnızca iki pencere değişir, öndeki en büyük yere oturur, tekrarında kimse oynamaz
// Aralık: düzeni yeni aralığa çekmek, gidip dönmek
const near = (p, q, tol) => ['x', 'y', 'width', 'height'].every(k => Math.abs(p[k] - q[k]) <= tol);
for (const a of areas) {
    const inner = gap => ({x: a.x - 12 + gap, y: a.y - 12 + gap, width: a.width + 24 - 2 * gap, height: a.height + 24 - 2 * gap});
    const work = inner(0);
    for (const kind of LAYOUTS) {
        for (let n = 2; n <= 9; n++) {
            const s = slots(kind, n, a, 12), order = [...s.keys()], big = largest(s);
            for (const front of order) {
                const next = promote(kind, order, s, front), moved = next.filter((w, p) => w !== order[p]).length;
                const can = kind === 'main' || kind === 'bento';
                count++;
                if (can && (big < 0 || next[big] !== front) || ![0, 2].includes(moved) || !can && moved ||
                    promote(kind, next, s, front).join() !== next.join()) {
                    bad++;
                    print('KALDI öndeki', kind, n, a.width, front, big, next.join());
                }
            }
            const links = [];
            s.forEach((p, i) => s.forEach((q, j) => {
                if (q.x - p.x - p.width === 12 && Math.min(p.y + p.height, q.y + q.height) > Math.max(p.y, q.y))
                    links.push([i, j, 'x']);
                if (q.y - p.y - p.height === 12 && Math.min(p.x + p.width, q.x + q.width) > Math.max(p.x, q.x))
                    links.push([i, j, 'y']);
            }));
            let now = s, old = 12;
            for (const gap of [20, 6, 12]) {
                now = respace(now, links, old, gap, work);
                old = gap;
                const room = inner(gap);
                count++;
                const wrong = links.some(([i, j, axis]) => gap !== (axis === 'x' ? now[j].x - now[i].x - now[i].width : now[j].y - now[i].y - now[i].height)) ||
                    now.some(r => r.x < room.x - 1 || r.y < room.y - 1 || r.x + r.width > room.x + room.width + 1 || r.y + r.height > room.y + room.height + 1);
                if (wrong || gap === 12 && !now.every((r, i) => near(r, s[i], 2))) {
                    bad++;
                    print('KALDI aralık', kind, n, a.width, gap, JSON.stringify(now));
                }
            }
        }
    }
}
print(`${bad ? 'KALDI' : 'GEÇTİ'} ${count} düzen, ${bad} hatalı`);
System.exit(bad ? 1 : 0);
