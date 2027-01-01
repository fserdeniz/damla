// İki pencerenin arasını dolduran cam. Pencerelerin içine yalnızca ortadaki kabarcık taşar.
uniform sampler2D tex;
uniform vec2 size;        // çizim dokusunun boyutu (px)
uniform vec4 first;       // pencereler: merkez.xy, yarı boyut.xy
uniform vec4 second;
uniform vec4 slab;        // aradaki cam: merkez.xy, yarı boyut.xy
uniform vec3 bulge;       // kabarcık: merkez.xy, yarıçap
uniform vec2 stretch;     // kabarcığın uzadığı yarı boy
uniform float opacity;

float smin(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.0) / k;
    return min(a, b) - h * h * k * 0.25;
}

float rect_sdf(vec2 p, vec4 r, float radius) {
    vec2 q = abs(p - r.xy) - r.zw + radius;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
}

float windows_sdf(vec2 p) {
    return min(rect_sdf(p, first, 12.0), rect_sdf(p, second, 12.0));
}

float bulge_sdf(vec2 p) {
    vec2 q = p - bulge.xy;
    return length(q - clamp(q, -stretch, stretch)) - bulge.z;
}

// Camın kendisi: şerit ve kabarcık
float body(vec2 p) {
    float d = rect_sdf(p, slab, min(4.0, min(slab.z, slab.w)));
    return bulge.z > 0.5 ? smin(d, bulge_sdf(p), 14.0) : d;
}

// Uçlarda pencere köşelerine doğru yayılan hali
float field(vec2 p) {
    return smin(body(p), windows_sdf(p), 18.0);
}

vec4 bond(vec2 p) {
    float near = body(p);
    if (near > 20.0)
        return vec4(0.0);
    float window = windows_sdf(p);
    float outside = clamp(window + 0.5, 0.0, 1.0);
    float joined = field(p);
    float cover = max(clamp(0.5 - joined, 0.0, 1.0) * outside * (1.0 - smoothstep(10.0, 18.0, near)),
        clamp(0.5 - near, 0.0, 1.0));
    float shadow = 0.22 * exp(-max(near, 0.0) * 0.22) * (1.0 - smoothstep(12.0, 20.0, near));
    vec4 below = vec4(0.0, 0.0, 0.0, shadow);
    if (cover <= 0.0)
        return below;

    vec2 e = vec2(1.0, 0.0);
    // Kabarcık pencerenin üstündeyken kendi kenarı, açıklıkta ise birleşik kenar parlar
    vec2 own = vec2(body(p + e.xy) - body(p - e.xy), body(p + e.yx) - body(p - e.yx));
    vec2 flow = vec2(field(p + e.xy) - field(p - e.xy), field(p + e.yx) - field(p - e.yx));
    vec2 n = mix(own, flow, outside);
    n = n / max(length(n), 0.001);
    float depth = max(-mix(near, joined, outside), 0.0);
    float bend = pow(1.0 - min(depth / 14.0, 1.0), 2.0);
    vec2 shift = -n * bend * 16.0;
    vec3 col;
    col.r = texture2D(tex, (p + shift * 0.94) / size).r;
    col.g = texture2D(tex, (p + shift) / size).g;
    col.b = texture2D(tex, (p + shift * 1.06) / size).b;
    col = mix(col, vec3(0.10, 0.11, 0.13), 0.16);

    float facing = dot(n, normalize(vec2(-0.45, -0.89)));
    float light = 0.30 + 0.70 * max(facing, 0.0) + 0.40 * max(-facing, 0.0);
    float rim = 1.0 - smoothstep(0.4, 1.9, depth);
    // Pencere kenarları boyunca ince çizgi; kabarcığın içinden geçmez
    float away = bulge.z > 0.5 ? smoothstep(-6.0, 2.0, bulge_sdf(p)) : 1.0;
    rim = max(rim, 0.55 * away * outside * (1.0 - smoothstep(0.4, 1.8, window)));
    col += rim * light * 0.62 + bend * 0.07;
    return mix(below, vec4(min(col, 1.0), 1.0), cover);
}
