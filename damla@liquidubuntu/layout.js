/// Kartların dock'un üstündeki yerleri. Saf hesap, kabuğa bağlı değil.

export const GAP = 22;
export const PILL_HEIGHT = 28;
export const PILL_GAP = 8;
export const PADDING = 7;
const LIFT = 34;             // ikon ile ilk etiket arası

/// sizes: [{width, height}] pencere boyutları; icon ve area: {x, y, width, height}.
/// Kartların cam dahil dikdörtgenlerini döndürür; ilk pencere alt satırda, ikona en yakındır.
export function layoutCards(sizes, icon, area) {
    const n = sizes.length;
    if (!n)
        return [];

    const room = {
        width: area.width - 2 * GAP,
        height: icon.y - LIFT - area.y,
    };
    const perRow = Math.max(1, Math.min(n, n <= 3 ? 3 : Math.ceil(Math.sqrt(n * 1.6))));
    const rows = Math.ceil(n / perRow);
    const maxWidth = Math.min(320, area.width * 0.16, (room.width - GAP * (perRow - 1)) / perRow - 2 * PADDING);
    const maxHeight = Math.min(maxWidth * 0.68,
        room.height / rows - PILL_HEIGHT - PILL_GAP - GAP - 2 * PADDING);

    const cards = sizes.map(({width, height}) => {
        const scale = Math.min(maxWidth / Math.max(width, 1), maxHeight / Math.max(height, 1), 1);
        return {
            width: Math.max(90, Math.round(width * scale)) + 2 * PADDING,
            height: Math.max(60, Math.round(height * scale)) + 2 * PADDING,
        };
    });

    let bottom = icon.y - LIFT;
    for (let row = 0; row < rows; row++) {
        const members = cards.slice(row * perRow, (row + 1) * perRow);
        const total = members.reduce((sum, c) => sum + c.width, 0) + GAP * (members.length - 1);
        const center = icon.x + icon.width / 2;
        let x = Math.round(Math.max(area.x + GAP,
            Math.min(center - total / 2, area.x + area.width - GAP - total)));
        const base = bottom - PILL_HEIGHT - PILL_GAP;
        for (const card of members) {
            card.x = x;
            card.y = base - card.height;
            x += card.width + GAP;
        }
        bottom = base - Math.max(...members.map(c => c.height)) - GAP;
    }
    return cards;
}
