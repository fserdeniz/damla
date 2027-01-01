// Pencere görüntüsünü esnetmeden gösterir: fazlası kırpılır, eksiği kenar rengiyle sürer.
uniform sampler2D tex;
uniform vec2 size;        // çizim dokusunun boyutu (px)
uniform vec2 shown;       // o an görünen pencere boyu
uniform vec2 full;        // görüntünün kendi boyu

vec4 at(vec2 p) {
    return texture2D(tex, (p + 2.0) / size);        // doku aktörden 2 px önce başlar
}

// Yedi renkten ötekilere en çok benzeyeni. Zemin çoğunluktadır; harfler, kaydırma
// çubuğu ve ince çizgiler azınlıkta kaldığından seçilmez.
vec4 common(vec4 c[7]) {
    vec4 best = c[0];
    float least = 99.0;
    for (int i = 0; i < 7; i++) {
        float sum = 0.0;
        for (int k = 0; k < 7; k++) {
            vec4 gap = abs(c[i] - c[k]);
            sum += min(gap.r + gap.g + gap.b + gap.a, 0.3);
        }
        if (sum < least) {
            least = sum;
            best = c[i];
        }
    }
    return best;
}

// Dolu yeri p'de biten satırın zemin rengi
vec4 ground(vec2 p) {
    if (p.y < 48.0)
        return at(p - vec2(9.0, 0.0));              // başlıkta düğmeler var, içeri girme
    vec4 c[7];
    for (int i = 0; i < 7; i++) {
        float inside = 9.0 + 9.0 * mod(float(i), 3.0);
        c[i] = at(vec2(p.x - inside, clamp(p.y + float(i - 3) * 4.0, 49.0, full.y - 4.0)));
    }
    return common(c);
}

// Dolu yeri p'de biten sütunun zemin rengi; durum çubuğunun yazıları en altta değildir
vec4 floorAt(vec2 p) {
    vec4 c[7];
    for (int i = 0; i < 7; i++) {
        float up = 3.0 + 2.5 * mod(float(i), 3.0);
        c[i] = at(vec2(clamp(p.x + float(i - 3) * 2.5, 4.0, full.x - 4.0), p.y - up));
    }
    return common(c);
}

// Görüntünün bittiği ya da uygulamanın henüz çizmediği (saydam) yer, o satırın zemin
// rengiyle kapanır. Eski kenar çizgisi ortada kalmasın diye son pikseller de kapanır.
vec4 filled(vec2 p) {
    vec2 last = full - 1.0;
    vec2 q = min(p, last);
    bool wide = shown.x > full.x + 0.5 && p.x > last.x - 3.0;
    bool tall = shown.y > full.y + 0.5 && p.y > last.y - 3.0;
    if (tall) {
        q.y = last.y - 9.0;
        if (!wide && at(q).a > 0.5)
            return floorAt(vec2(q.x, last.y));
    }
    vec4 col = at(q);
    if (!wide && col.a > 0.5 && at(vec2(min(q.x + 4.0, last.x), q.y)).a > 0.5 && at(vec2(q.x, min(q.y + 4.0, last.y))).a > 0.5)
        return col;
    for (int i = 0; i < 48; i++) {
        float x = last.x - float(i) * (8.0 + float(i) * 0.6);
        if (x < 24.0) break;
        if (x > q.x + 4.0) continue;
        if (at(vec2(x, q.y)).a > 0.5) return ground(vec2(x, q.y));
    }
    for (int i = 0; i < 48; i++) {
        float y = last.y - float(i) * (8.0 + float(i) * 0.6);
        if (y < 24.0) break;
        if (y > q.y + 4.0) continue;
        if (at(vec2(q.x, y)).a > 0.5) return floorAt(vec2(q.x, y));
    }
    return col;
}

vec4 skin(vec2 uv) {
    vec2 p = uv * size - 2.0;
    vec2 e = abs(p - shown * 0.5) - shown * 0.5 + 11.0;
    float d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - 11.0;
    float cover = clamp(0.5 - d, 0.0, 1.0);
    if (cover <= 0.0)
        return vec4(0.0);
    return filled(p) * cover;
}
