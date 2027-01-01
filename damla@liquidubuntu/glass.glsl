// Cam damla: yuvarlak dikdörtgenlerin ve boyunların yumuşak birleşimi (SDF).
uniform sampler2D tex;
uniform vec2 size;            // çizim dokusunun boyutu (px)
uniform vec4 rects[25];       // merkez.xy, yarı boyut.xy
uniform float radii[25];
uniform vec4 links[12];       // boyun: a.xy, b.xy
uniform float link_radii[12];
uniform float highlight[25];
uniform float rect_count;
uniform float link_count;
uniform float blend;          // birleşme yumuşaklığı (px)
uniform float opacity;
uniform float tint;           // koyulaştırma: 0 yok, 1 tam
uniform float adapt;          // açık zeminde eklenen koyuluk (yazı okunsun)

vec3 darken(vec3 col, float amount) {
    float luma = dot(col, vec3(0.30, 0.59, 0.11));
    return mix(col, vec3(0.10, 0.11, 0.13), min(tint + adapt * luma, 0.9) * amount);
}

float smin(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / k;
    return min(a, b) - h * h * k * 0.25;
}

float rect_sdf(vec2 p, vec4 r, float radius) {
    vec2 q = abs(p - r.xy) - r.zw + radius;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

// Uçları kalın, ortası incelen boyun
float link_sdf(vec2 p, vec4 l, float radius) {
    vec2 ab = l.zw - l.xy;
    float t = clamp(dot(p - l.xy, ab) / max(dot(ab, ab), 1.0), 0.0, 1.0);
    float bow = 2.0 * t - 1.0;
    return length(p - l.xy - ab * t) - radius * (0.55 + 0.45 * bow * bow);
}

float field(vec2 p) {
    float d = 1e5;
    for (int i = 0; i < 25; i++) {
        if (float(i) >= rect_count) break;
        if (rects[i].z > 0.5)
            d = smin(d, rect_sdf(p, rects[i], radii[i]), blend);
    }
    for (int i = 0; i < 12; i++) {
        if (float(i) >= link_count) break;
        if (link_radii[i] > 2.5)
            d = smin(d, link_sdf(p, links[i], link_radii[i]), max(blend, 14.0));
    }
    return d;
}

vec4 glass(vec2 p) {
    float d = field(p);
    if (d > 22.0)
        return vec4(0.0);

    // Gölge
    float shadow = 0.30 * exp(-max(d, 0.0) * 0.20);
    vec4 below = vec4(0.0, 0.0, 0.0, d > 0.0 ? shadow * (1.0 - smoothstep(16.0, 22.0, d)) : 0.0);
    float cover = clamp(0.5 - d, 0.0, 1.0);
    if (cover <= 0.0)
        return below;

    vec3 col;
    float depth = max(-d, 0.0);
    if (depth < 26.0) {
        vec2 e = vec2(1.0, 0.0);
        vec2 n = vec2(field(p + e.xy) - field(p - e.xy), field(p + e.yx) - field(p - e.yx));
        n = n / max(length(n), 0.001);

        // Mercek: kenara yaklaştıkça zemin içe doğru bükülür
        float bend = pow(1.0 - depth / 26.0, 2.5);
        vec2 shift = -n * bend * 30.0;
        col.r = texture2D(tex, (p + shift * 0.94) / size).r;
        col.g = texture2D(tex, (p + shift) / size).g;
        col.b = texture2D(tex, (p + shift * 1.06) / size).b;
        col = darken(col, 1.0 - bend);

        // Kenar parlaması: ışık sol üstten, zayıf yansıması sağ alttan
        float facing = dot(n, normalize(vec2(-0.45, -0.89)));
        float light = 0.30 + 0.70 * max(facing, 0.0) + 0.40 * max(-facing, 0.0);
        float rim = 1.0 - smoothstep(0.6, 2.2, depth);
        col += rim * light * 0.75;
        col += bend * light * 0.10;
    } else {
        col = darken(texture2D(tex, p / size).rgb, 1.0);
    }

    // Üzerinde durulan kartın mavi halkası
    for (int i = 0; i < 25; i++) {
        if (float(i) >= rect_count) break;
        if (highlight[i] > 0.01) {
            float r = rect_sdf(p, rects[i], radii[i]);
            float ring = smoothstep(-5.0, -3.5, r) * (1.0 - smoothstep(0.0, 1.0, r));
            col = mix(col, vec3(0.21, 0.52, 0.89), max(ring, 0.25 * step(r, 0.0)) * highlight[i]);
        }
    }
    return mix(below, vec4(min(col, 1.0), 1.0), cover);
}
