/* Samy Studio intro. Renders raw RGB frames to stdout.
 * gcc -O3 -march=native -ffast-math -fopenmp intro.c -o intro -lm
 * ./intro <asset folder> [first frame] [last frame] [width] | ffmpeg ...
 */
#include <math.h>
#include <omp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define N 90000
#define FPS 60
#define T_BURST 1.40f
#define T_CHARGE 3.12f
#define T_HIT 3.66f
#define T_END 6.60f
typedef struct { float x, y, z; } V;
typedef struct { float *d; int w, h; float u; } Sdf;
static int W, H; static float K; /* pixels per 1920-wide unit */
static float *acc[8], *glow, *base; static int threads;
static float (*tgtE[2])[3], (*tgtS[2])[3];
static float *seed;
static const float WHITE[3] = {.953f, .957f, .965f}, MINT[3] = {.408f, .886f, .765f}, BLUE[3] = {.357f, .69f, 1.f}, ORANGE[3] = {1.f, .584f, .267f}, BG[3] = {9 / 255.f, 11 / 255.f, 15 / 255.f};
static inline float cl(float x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
static inline float sm(float x) { x = cl(x); return x * x * (3 - 2 * x); }
static inline float mix(float a, float b, float k) { return a + (b - a) * k; }
static inline float outq(float x) { x = 1 - cl(x); return 1 - x * x * x * x; }
static inline float backo(float x) { x = cl(x) - 1; return 1 + 2.4f * x * x * x + 1.4f * x * x; }
static inline float hash(int n) { unsigned x = n * 1664525u + 1013904223u; x ^= x >> 15; x *= 2246822519u; x ^= x >> 13; x *= 3266489917u; x ^= x >> 16; return x / 4294967296.f; }
static void *load(const char *dir, const char *name, long *size) {
  char p[512]; snprintf(p, 512, "%s/%s", dir, name); FILE *f = fopen(p, "rb"); if (!f) { perror(p); exit(1); }
  fseek(f, 0, 2); long n = ftell(f); rewind(f); void *b = malloc(n); if (fread(b, 1, n, f) != (size_t)n) exit(1); fclose(f); if (size) *size = n; return b;
}
static Sdf sdf(const char *dir, const char *name, int w, int h, float units) { char p[64]; snprintf(p, 64, "%s.sdf", name); return (Sdf){load(dir, p, 0), w, h, w / units}; }
static inline float at(const Sdf *s, float x, float y) {
  x = x * s->u - .5f; y = y * s->u - .5f; if (x < 0 || y < 0 || x >= s->w - 1 || y >= s->h - 1) return -99;
  int i = x, j = y; x -= i; y -= j; const float *p = s->d + j * s->w + i;
  return (p[0] * (1 - x) + p[1] * x) * (1 - y) + (p[s->w] * (1 - x) + p[s->w + 1] * x) * y;
}
/* ---- camera ---- */
static float camz, shx, shy, roll;
static inline int project(V p, float *x, float *y, float *f) {
  float z = p.z + camz; if (z < .6f) return 0; *f = 10 / z; float cr = cosf(roll), sr = sinf(roll);
  *x = W * .5f + (p.x * cr - p.y * sr) * 180 * K * *f + shx; *y = H * .5f - (p.x * sr + p.y * cr) * 180 * K * *f + shy; return 1;
}
/* ---- additive drawing ---- */
static inline void splat(float *b, float x, float y, const float *c, float e) {
  x -= .5f; y -= .5f; int i = floorf(x), j = floorf(y); if (i < 0 || j < 0 || i >= W - 1 || j >= H - 1) return; x -= i; y -= j;
  float w[4] = {(1 - x) * (1 - y) * e, x * (1 - y) * e, (1 - x) * y * e, x * y * e}; float *p = b + (j * W + i) * 3, *q = p + W * 3;
  for (int k = 0; k < 3; k++) { p[k] += c[k] * w[0]; p[k + 3] += c[k] * w[1]; q[k] += c[k] * w[2]; q[k + 3] += c[k] * w[3]; }
}
static void blob(float *b, float x, float y, float r, const float *c, float e) {
  if (r < 1.1f) { splat(b, x, y, c, e); return; } if (r > 26 * K) r = 26 * K; int R = r + 1; float n = e / (1.8f * r * r);
  for (int j = -R; j <= R; j++) for (int i = -R; i <= R; i++) { int X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
    float d = 1 - (i * i + j * j) / (r * r); if (d <= 0) continue; float *p = b + (Y * W + X) * 3; for (int k = 0; k < 3; k++) p[k] += c[k] * d * n; }
}
/* ---- particle choreography ---- */
static const float PATH[6][3] = {{0, 0, 0}, {-3.3f, 1.9f, -1.5f}, {-4.9f, -.6f, -4.9f}, {-.6f, -2.3f, -4.6f}, {-.9f, 1.7f, -1.2f}, {-2.85f, .1f, 0}};
static V head(float u, int side) {
  u = cl(u) * 5; int i = u; if (i > 4) i = 4; u -= i; float r[3];
  for (int k = 0; k < 3; k++) { float a = PATH[i ? i - 1 : 0][k], b = PATH[i][k], c = PATH[i + 1][k], d = PATH[i < 4 ? i + 2 : 5][k];
    r[k] = .5f * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - 3 * c + d - a) * u * u * u); }
  return side ? (V){-r[0], -r[1], r[2]} : (V){r[0], r[1], r[2]};
}
#define ES 3.35f
#define SS 3.35f
static V emblem(int i, int side, float t) { float p = 1 + .012f * sinf(t * 9); return (V){(side ? 2.85f : -2.85f) + tgtE[side][i][0] * ES * p, tgtE[side][i][1] * ES * p, 0}; }
static V where(int i, int side, float t, float *e) {
  const float *s = seed + (i + side * N) * 6; *e = 1;
  if (t < T_BURST) {
    float speed = .42f + .5f * sm(t / 1.2f), u = s[0] + t * speed; u -= floorf(u);
    float pull = 1 - sm((t - T_BURST + .34f) / .30f), r = (.10f + 6.6f * powf(1 - u, 1.7f)) * pull;
    float a = side * 3.14159f + (s[1] - .5f) * 1.5f + 7.5f * powf(u, 1.5f) + t * 1.7f, th = (s[2] - .5f) * (.12f + r * .16f);
    float x = r * cosf(a), z = r * sinf(a), ti = 1.13f + .1f * sinf(t); *e = sm(u / .12f) * sm(t / .7f) * (.7f + 1.9f * u + (s[4] > .85f ? 3 : 0)) * (.25f + .75f * pull);
    return (V){x + z * .22f, z * cosf(ti) + th * sinf(ti), z * sinf(ti) - th * cosf(ti)};
  }
  float lag = s[0] * s[0], u = (t - T_BURST) / 1.02f - lag * .30f;
  float wE = sm((u - .74f - .1f * s[3]) / .26f); V p;
  if (wE < 1) {
    float ue = u < 0 ? 0 : 1 - powf(1 - cl(u), 1.35f); V h = head(ue, side);
    float sp = (.05f + .55f * lag + .10f * s[4]) * sm(u * 5) * (1 - .5f * wE), a = s[1] * 6.2832f + u * 13 + lag * 9, q = sqrtf(s[2]);
    p = (V){h.x + cosf(a) * sp * q, h.y + sinf(a) * sp * q, h.z + sinf(a * 1.3f + 1) * sp * q};
    V g = emblem(i, side, t); p.x = mix(p.x, g.x, wE); p.y = mix(p.y, g.y, wE); p.z = mix(p.z, g.z, wE);
    *e = (u < 0 ? .1f : 1.9f + 2.2f * (1 - lag) * (s[4] > .6f)) * mix(1, .75f, wE);
  } else { p = emblem(i, side, t); *e = .55f; }
  if (t > T_CHARGE - .02f) {
    float w = cl((t - T_CHARGE - s[3] * .27f) / (T_HIT - T_CHARGE - .27f)); w = w * w * sqrtf(w); float b = sinf(3.14159f * sqrtf(w)) , sg = side ? -1 : 1;
    V g = {tgtS[side][i][0] * SS, tgtS[side][i][1] * SS, 0};
    float k = 1 - .55f * b; p.x = mix(p.x, g.x, w) - sg * b * .25f; p.y = mix(p.y, g.y, w) * k + sg * b * (.95f + .35f * s[4]); p.z = mix(p.z, g.z, w) - b * .5f * s[2]; *e = mix(*e, 2.6f, b);
  }
  if (t > T_HIT) {
    float d = t - T_HIT; if (s[5] > .42f) { *e = 1.2f * (1 - sm(d / .16f)); return p; }
    float v = (1.6f + 15 * s[4] * s[4] * s[4]) * (1 - expf(-2.6f * d)) / 2.6f, a = atan2f(p.y, p.x) + (s[1] - .5f) * 1.3f, c = (s[2] - .5f) * 1.7f;
    p.x += cosf(a) * v + .12f * sinf(d * 2 + s[0] * 40); p.y += sinf(a) * v * .8f + .1f * cosf(d * 1.7f + s[3] * 40) + d * .05f; p.z += c * v * 1.3f - v * .25f;
    *e = (s[4] > .55f ? 9.f : 2.4f) * expf(-1.75f * d) * (.6f + .4f * sinf(d * 16 + s[3] * 50));
  }
  return p;
}
static void particles(float t) {
  float dt = .55f / FPS;
#pragma omp parallel for schedule(static)
  for (int k = 0; k < 2 * N; k++) {
    float *b = acc[omp_get_thread_num()]; int side = k >= N, i = k - side * N; float e, e0, x0, y0, f0, x1, y1, f1; const float *s = seed + k * 6;
    float edge = t > T_BURST ? T_BURST : 0; if (t > T_HIT) edge = T_HIT; float tp = t - dt < edge ? edge : t - dt;
    V p = where(i, side, t, &e), q = where(i, side, tp, &e0); if (e < .004f || !project(p, &x1, &y1, &f1) || !project(q, &x0, &y0, &f0)) continue;
    float col[3]; const float *own = side ? ORANGE : BLUE, *end = side ? MINT : WHITE;
    float white = t < T_BURST ? s[5] * .35f : tgtE[side][i][2] > .5f ? .75f * sm((t - T_BURST - .75f) / .3f) + .12f : .06f; float turn = sm((t - T_HIT + .12f) / .3f);
    for (int c = 0; c < 3; c++) col[c] = mix(mix(own[c], 1, white), t > T_HIT ? (s[1] < .6f ? own[c] : MINT[c]) : end[c], turn);
    float dx = x1 - x0, dy = y1 - y0, len = sqrtf(dx * dx + dy * dy); if (len > 400 * K) continue; int n = 1 + len / 1.3f; if (n > 90) n = 90;
    float r = f1 * f1 * .75f * K * (.5f + s[4]); float en = e * .30f * K * K * f1 * (r > 1.1f ? 1.8f : 1) / n; if (t < T_BURST) en *= .75f;
    if (t > T_HIT && s[0] > .95f) { r = fmaxf(r, 1.7f * K); en *= 26; }
    if (r > 2.2f && n > 24) n = 24, en = e * .5f * K * K * f1 / n;
    for (int j = 0; j < n; j++) { float u = (j + s[3]) / n; blob(b, x0 + dx * u, y0 + dy * u, r, col, en); }
  }
}
static void dust(float t) {
  for (int k = 0; k < 900; k++) { V p = {(hash(k) - .5f) * 16 + t * .1f * (hash(k + 9999) - .5f), (hash(k + 1000) - .5f) * 9 + t * .09f, hash(k + 2000) * 9 - 5}; float x, y, f; if (!project(p, &x, &y, &f)) continue;
    float e = (.25f + .75f * powf(.5f + .5f * sinf(t * (1 + hash(k + 3000) * 2) + k), 3)) * .5f * K * K * sm(t / 1.2f); blob(acc[0], x, y, .9f * f * K, k % 3 ? MINT : k % 2 ? BLUE : ORANGE, e); }
}
static void arcs(float t) {
  float on = sm((t - 2.85f) / .12f) * (1 - sm((t - T_CHARGE - .1f) / .2f)); if (on <= 0) return; int fr = t * 30;
  for (int a = 0; a < 5; a++) { if (hash(fr * 7 + a) < .3f) continue; float ys = (hash(fr * 13 + a) - .5f) * .9f, ye = (hash(fr * 17 + a + 40) - .5f) * .9f, px = 0, py = 0;
    for (int j = 0; j <= 700; j++) { float u = j / 700.f, env = sinf(3.14159f * u), y = mix(ys, ye, u);
      for (int o = 0; o < 5; o++) { float fq = 3 * powf(2.1f, o), q = u * fq; int c = q; float n0 = hash(c + o * 97 + a * 991 + fr * 31), n1 = hash(c + 1 + o * 97 + a * 991 + fr * 31); y += (mix(n0, n1, q - c) - .5f) * 1.1f * env * powf(.55f, o); }
      V p = {mix(-1.5f, 1.5f, u), y, 0}; float x, Y, f; project(p, &x, &Y, &f); if (j) { float c[3]; for (int k = 0; k < 3; k++) c[k] = mix(mix(BLUE[k], ORANGE[k], u), 1, .45f); int n = 1 + hypotf(x - px, Y - py);
        for (int m = 0; m < n; m++) blob(acc[0], mix(px, x, m / (float)n), mix(py, Y, m / (float)n), 1.4f * K, c, (a ? 1.6f : 4.f) * on * K * K); } px = x; py = Y; } }
}
static void ring(float age, float speed, float squash, const float *col, float e, float wd) {
  if (age <= 0 || age > 1.3f) return; float R = speed * (1 - expf(-3.2f * age)) / 3.2f * 180 * K, w = (wd + age * 34) * K, a = e * expf(-4.2f * age);
#pragma omp parallel for
  for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { float dx = x - W * .5f - shx, dy = (y - H * .5f - shy) / squash, r = sqrtf(dx * dx + dy * dy), d = (r - R) / w; if (d > 3 || d < -7) continue;
    float v = a * (d > 0 ? expf(-d * d * 2.2f) : expf(d * 1.1f)) * (.75f + .25f * sinf(atan2f(dy, dx) * 23 + r * .01f)); float *p = glow + (y * W + x) * 3; for (int k = 0; k < 3; k++) p[k] += col[k] * v; }
}
static void core(float r, float e, const float *c) { if (e <= 0) return; r *= 180 * K; float cx = W * .5f + shx, cy = H * .5f + shy;
#pragma omp parallel for
  for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { float d = ((x - cx) * (x - cx) + (y - cy) * (y - cy)) / (r * r); float v = e * (expf(-d * 3) * 1.6f + .10f / (1 + d * .8f) / (1 + d * .02f)); if (v < .001f) continue; float *p = glow + (y * W + x) * 3; for (int k = 0; k < 3; k++) p[k] += mix(c[k], 1, cl(expf(-d * 4) * e * .5f - .1f)) * v; } }
/* ---- bevelled solid shapes ---- */
typedef struct { const Sdf *s; float cx, cy, x, y, scale, rot, alpha, flat, sweep, bevel, depth; float col[3], glow; } Solid;
static void solid(Solid o) {
  if (o.alpha <= 0) return; float s = o.scale * K, cr = cosf(o.rot), sr = sinf(o.rot), X0 = W * .5f + o.x * K + shx, Y0 = H * .5f + o.y * K + shy, persp = .0011f; int layers = fabsf(sr) > .01f ? 16 : 0;
  float half = o.s->w / o.s->u * s * .62f + 40, hh = o.s->h / o.s->u * s * .62f + 40;
  int x0 = fmaxf(0, X0 - half), x1 = fminf(W, X0 + half), y0 = fmaxf(0, Y0 - hh), y1 = fminf(H, Y0 + hh); if (o.s->w / o.s->u > 300) { x0 = 0; x1 = W; }
#pragma omp parallel for schedule(dynamic, 16)
  for (int y = y0; y < y1; y++) for (int x = x0; x < x1; x++) {
    float *b = base + (y * W + x) * 3;
    for (int l = layers; l >= 0; l--) {
      float zs = l * o.depth / 16, sx = x + .5f - X0 - sr * zs * s, sy = y + .5f - Y0, den = s * cr - sx * sr * persp * s; float px = sx / den, py = sy * (1 + px * sr * persp) / s;
      float d = at(o.s, px + o.cx, py + o.cy), a = cl(d * s * .97f + .5f) * o.alpha; if (a <= 0) continue; float c[3];
      if (l) { float v = .16f + .24f * (1 - l / 16.f); for (int k = 0; k < 3; k++) c[k] = o.col[k] * v; }
      else {
        float h = 1.2f, gx = at(o.s, px + o.cx + h, py + o.cy) - at(o.s, px + o.cx - h, py + o.cy), gy = at(o.s, px + o.cx, py + o.cy + h) - at(o.s, px + o.cx, py + o.cy - h), gl = sqrtf(gx * gx + gy * gy) + 1e-4f;
        float q = cl(d / o.bevel), slope = (1 - q * q) * .95f; float nx = -gx / gl * slope, ny = -gy / gl * slope, nz = sqrtf(fmaxf(.02f, 1 - nx * nx - ny * ny)); float rx = nx * cr + nz * sr;
        float key = fmaxf(0, rx * -.45f + ny * -.62f + nz * .62f), rim = powf(cl(rx * .75f + ny * .35f + .12f), 3), env = .5f + .5f * sinf((ny * 2.6f + rx * 1.6f) * 2.2f + py * .012f);
        float u = (px + py * .55f), band = expf(-powf((u - o.sweep) / 17, 2)) + .5f * expf(-powf((u - o.sweep + 42) / 6, 2)); float spec = powf(cl(key), 26) * .9f;
        for (int k = 0; k < 3; k++) { float m = o.col[k] * (.38f + .68f * key + .24f * env) + spec * .55f + rim * mix(o.col[k], 1, .3f) * .5f; c[k] = mix(m, o.col[k], o.flat) + band * .75f * (.35f + .65f * o.col[k]); }
        if (o.glow > 0 || band > .02f) { float *g = glow + (y * W + x) * 3; for (int k = 0; k < 3; k++) g[k] += a * (o.col[k] * o.glow + band * .55f * o.col[k]); }
      }
      for (int k = 0; k < 3; k++) b[k] = mix(b[k], c[k], a);
    }
  }
}
/* ---- post ---- */
static float *lvl[7]; static int lw[7], lh[7];
static void blurpass(float *a, float *t, int w, int h, float sg) { int R = sg * 2.6f + 1; float k[64], n = 0; for (int i = 0; i <= R; i++) { k[i] = expf(-i * i / (2 * sg * sg)); n += i ? 2 * k[i] : k[i]; }
#pragma omp parallel for
  for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) for (int c = 0; c < 3; c++) { float v = 0; for (int i = -R; i <= R; i++) { int X = x + i; X = X < 0 ? 0 : X >= w ? w - 1 : X; v += a[(y * w + X) * 3 + c] * k[abs(i)]; } t[(y * w + x) * 3 + c] = v / n; }
#pragma omp parallel for
  for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) for (int c = 0; c < 3; c++) { float v = 0; for (int i = -R; i <= R; i++) { int Y = y + i; Y = Y < 0 ? 0 : Y >= h ? h - 1 : Y; v += t[(Y * w + x) * 3 + c] * k[abs(i)]; } a[(y * w + x) * 3 + c] = v / n; } }
static inline void bil(const float *a, int w, int h, float x, float y, float *o) { x = x < 0 ? 0 : x > w - 1.001f ? w - 1.001f : x; y = y < 0 ? 0 : y > h - 1.001f ? h - 1.001f : y; int i = x, j = y; x -= i; y -= j; const float *p = a + (j * w + i) * 3, *q = p + w * 3; for (int c = 0; c < 3; c++) o[c] = (p[c] * (1 - x) + p[c + 3] * x) * (1 - y) + (q[c] * (1 - x) + q[c + 3] * x) * y; }
static float *tmp, *rays, *streak, *comp;
static void post(float t, unsigned char *out, int frame) {
  const float *src = glow; int sw = W, sh = H;
  for (int l = 0; l < 6; l++) { int w = lw[l], h = lh[l];
#pragma omp parallel for
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) for (int c = 0; c < 3; c++) { const float *p = src + (y * 2 * sw + x * 2) * 3 + c; float v = p[0] + p[3] + p[sw * 3] + p[sw * 3 + 3]; lvl[l][(y * w + x) * 3 + c] = fminf(v * .25f, l ? 1e9f : 12); }
    src = lvl[l]; sw = w; sh = h; }
  for (int l = 0; l < 6; l++) blurpass(lvl[l], tmp, lw[l], lh[l], l ? 2.2f : 1.4f);
  int w = lw[1], h = lh[1]; float cx = w * .5f + shx / 4, cy = h * .5f + shy / 4;
#pragma omp parallel for schedule(dynamic, 8)
  for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) { float v[3] = {0}, o[3], wt = 1, n = 0, j = hash(x * 3 + y * 7919 + 5) ; for (int i = 0; i < 40; i++) { float k = 1 - (i + j) / 40 * .82f; bil(lvl[1], w, h, cx + (x - cx) * k, cy + (y - cy) * k, o); for (int c = 0; c < 3; c++) v[c] += o[c] * wt; n += wt; wt *= .965f; } for (int c = 0; c < 3; c++) rays[(y * w + x) * 3 + c] = v[c] / n; }
  blurpass(rays, tmp, w, h, 1.3f);
  int w2 = lw[2], h2 = lh[2]; /* horizontal lens streak */
#pragma omp parallel for
  for (int y = 0; y < h2; y++) for (int dir = 0; dir < 2; dir++) { float v[3] = {0}; for (int i = 0; i < w2; i++) { int x = dir ? w2 - 1 - i : i; for (int c = 0; c < 3; c++) { v[c] = v[c] * .982f + fmaxf(0, lvl[2][(y * w2 + x) * 3 + c] - 1.1f) * .018f; float *p = streak + (y * w2 + x) * 3 + c; *p = dir ? *p + v[c] : v[c]; } } }
  blurpass(streak, tmp, w2, h2, 3.4f);
  float hit = t > T_HIT ? expf(-(t - T_HIT) * 5) : 0, bst = t > T_BURST ? expf(-(t - T_BURST) * 6) : 0, ca = (hit * 9 + bst * 7 + (t > T_CHARGE && t < T_HIT ? 3 * (t - T_CHARGE) : 0)) * K, rw = .55f + .5f * (hit + bst) + (t < T_BURST ? .5f * sm(t / 1.2f) : 0); if (t > 4.4f) rw *= 1 - .75f * sm((t - 4.4f) / 1.2f);
  float bl = t > 4.6f ? 1 - .5f * sm((t - 4.6f) / 1.4f) : 1;
#pragma omp parallel for
  for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { float g[3], o[3]; const float *p = glow + (y * W + x) * 3; for (int c = 0; c < 3; c++) g[c] = p[c] * .85f;
    static const float ww[6] = {.22f, .20f, .17f, .15f, .12f, .10f}; for (int l = 0; l < 6; l++) { float d = 2 << l; bil(lvl[l], lw[l], lh[l], (x + .5f) / d - .5f, (y + .5f) / d - .5f, o); for (int c = 0; c < 3; c++) g[c] += o[c] * ww[l] * bl; }
    bil(rays, w, h, (x + .5f) / 4 - .5f, (y + .5f) / 4 - .5f, o); for (int c = 0; c < 3; c++) g[c] += o[c] * rw; bil(streak, w2, h2, (x + .5f) / 8 - .5f, (y + .5f) / 8 - .5f, o); g[0] += o[0] * .8f; g[1] += o[1] * .95f; g[2] += o[2] * 1.15f;
    float ex = fabsf(x / (float)W * 2 - 1), ey = fabsf(y / (float)H * 2 - 1), vig = 1 - .75f * powf(ex, 5) - .55f * powf(ey, 5); vig = vig < .08f ? .08f : vig; float mx = fmaxf(g[0], fmaxf(g[1], g[2])), hot = cl((mx - 1.4f) * .22f);
    for (int c = 0; c < 3; c++) { float v = 1 - expf(-mix(g[c], mx, hot) * vig); comp[(y * W + x) * 3 + c] = 1 - (1 - base[(y * W + x) * 3 + c]) * (1 - v); } }
  float age = t > T_HIT ? t - T_HIT : t > T_BURST ? t - T_BURST : 9, R = 11 * (1 - expf(-3.2f * age)) / 3.2f * 180 * K, amp = age < 1 ? 26 * K * expf(-4 * age) : 0;
#pragma omp parallel for
  for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) { float dx = x - W * .5f, dy = y - H * .5f, r = sqrtf(dx * dx + dy * dy) + 1e-3f, ux = dx / r, uy = dy / r, d = (r - R) / (60 * K), off = -amp * expf(-d * d), k = ca * r / (W * .5f); float o[3], c[3];
    if (amp < .3f && ca < .15f) { const float *p = comp + (y * W + x) * 3; c[0] = p[0]; c[1] = p[1]; c[2] = p[2]; }
    else { bil(comp, W, H, x + ux * (off + k), y + uy * (off + k), o); c[0] = o[0]; bil(comp, W, H, x + ux * off, y + uy * off, o); c[1] = o[1]; bil(comp, W, H, x + ux * (off - k), y + uy * (off - k), o); c[2] = o[2]; }
    unsigned char *q = out + (y * W + x) * 3; float n = hash(x + y * W + frame * 7907) + hash(x + y * W + frame * 104729 + 17) - 1; for (int i = 0; i < 3; i++) { float v = c[i] * 255 + n * .7f + .5f; q[i] = v < 0 ? 0 : v > 255 ? 255 : v; } }
}
int main(int argc, char **argv) {
  const char *dir = argv[1]; int first = argc > 2 ? atoi(argv[2]) : 0, last = argc > 3 ? atoi(argv[3]) : (int)(T_END * FPS); W = argc > 4 ? atoi(argv[4]) : 1920; H = W * 9 / 16; K = W / 1920.f; int step = argc > 5 ? atoi(argv[5]) : 1;
  threads = omp_get_max_threads(); if (threads > 8) omp_set_num_threads(threads = 8); size_t px = (size_t)W * H * 3; for (int i = 0; i < threads; i++) acc[i] = malloc(px * 4); glow = malloc(px * 4); base = malloc(px * 4); comp = malloc(px * 4); tmp = malloc(px * 4); unsigned char *out = malloc(px);
  for (int l = 0, w = W, h = H; l < 6; l++) { w /= 2; h /= 2; lw[l] = w; lh[l] = h; lvl[l] = malloc(w * h * 12); } rays = malloc(lw[1] * lh[1] * 12); streak = malloc(lw[2] * lh[2] * 12);
  tgtE[0] = load(dir, "falco.pts", 0); tgtE[1] = load(dir, "fox.pts", 0); tgtS[0] = load(dir, "top.pts", 0); tgtS[1] = load(dir, "bottom.pts", 0); seed = malloc(2 * N * 6 * 4); for (int i = 0; i < 2 * N * 6; i++) seed[i] = hash(i + 77);
  Sdf top = sdf(dir, "samy_top", 1024, 1024, 256), bot = sdf(dir, "samy_bottom", 1024, 1024, 256), rg = sdf(dir, "ring", 1024, 1024, 256), fa = sdf(dir, "falco", 1024, 1024, 256), fo = sdf(dir, "fox", 1024, 1024, 256), st = sdf(dir, "studio", 1600, 180, 800), let[4]; for (int i = 0; i < 4; i++) { char n[16]; snprintf(n, 16, "letter%d", i); let[i] = sdf(dir, n, 1600, 520, 800); }
  for (int fr = first; fr < last; fr += step) {
    float t = fr / (float)FPS; for (int i = 0; i < threads; i++) memset(acc[i], 0, px * 4); memset(glow, 0, px * 4); for (size_t i = 0; i < px; i++) base[i] = BG[i % 3];
    float hit = t > T_HIT ? t - T_HIT : 9, bst = t > T_BURST ? t - T_BURST : 9, shake = (22 * expf(-6 * hit) + 13 * expf(-7 * bst) + (t < T_BURST ? 3.5f * powf(t / T_BURST, 5) : 0)) * K; shx = shake * sinf(t * 91) ; shy = shake * cosf(t * 113 + 1);
    camz = t < T_BURST ? 11.2f - 1.5f * sm(t / T_BURST) : t < T_HIT ? 10 + .55f * sinf((t - T_BURST) * 1.4f) : 10; roll = t > T_BURST && t < T_HIT ? .10f * sinf((t - T_BURST) / (T_HIT - T_BURST) * 6.2832f) * (1 - sm((t - 2.4f) / .3f)) : 0;
    particles(t); dust(t); arcs(t);
#pragma omp parallel for
    for (size_t i = 0; i < px; i++) { float v = 0; for (int k = 0; k < threads; k++) v += acc[k][i]; glow[i] = v; }
    float wh[3] = {.85f, 1, .97f};
    if (t < T_BURST) { float g = powf(t / T_BURST, 2.2f), pull = 1 - sm((t - T_BURST + .12f) / .1f); core((.10f + .34f * g) * (1 + .10f * sinf(t * 47) * g) * (.15f + .85f * pull), (.25f + 2.6f * g) * sm(t / .4f), MINT); }
    else { core(.35f + bst * 3, 7 * expf(-24 * bst), wh); core(1.6f, 1.1f * expf(-5 * bst), MINT); ring(bst, 13, .42f, MINT, 5.5f, 4); }
    if (t > T_CHARGE && t <= T_HIT) { float g = powf((t - T_CHARGE) / (T_HIT - T_CHARGE), 4); core(.2f + .5f * g, 2.2f * g, wh); }
    if (t > T_HIT) { core(.6f + hit * 6, 8 * expf(-12 * hit), wh); core(2.4f, 1.0f * expf(-3.2f * hit), MINT); ring(hit, 14, 1, MINT, 6.5f, 6); ring(hit - .07f, 9, 1, WHITE, 1.0f, 3); }
    float ea = sm((t - 2.38f) / .22f) * (1 - sm((t - T_CHARGE + .02f) / .14f)); /* the two emblems, face to face */
    if (ea > 0) for (int s = 0; s < 2; s++) { float sc = ES * 180 / 256 * 10 / camz * (1 + .012f * sinf(t * 9)), x = (s ? 1 : -1) * 2.85f * 180 * 10 / camz; Solid o = {&rg, 128, 135, x, 0, sc, 0, ea, .25f, -150 + (t - 2.4f) * 620, 7, 0, {0}, .30f}; memcpy(o.col, s ? ORANGE : BLUE, 12); solid(o); o.s = s ? &fo : &fa; memcpy(o.col, WHITE, 12); o.glow = .10f; solid(o); }
    if (t > T_HIT - .03f) { /* the mark lands, turns to metal, then settles into the flat logo */
      float d = t - T_HIT, mv = sm((d - .42f) / .62f), sc = mix(SS * 180 / 256, 1.86f, mv) * (1 + .55f * powf(1 - cl(d / .34f), 3)) * (1 + .010f * d), rot = .62f * powf(1 - cl((d + .03f) / 1.15f), 2.2f), y = mix(0, -112, mv), flat = sm((d - 1.1f) / 1.1f), hue = sm((d - .12f) / .6f); Solid o = {&top, 121, 128.5f, 0, y, sc, rot, cl((d + .03f) / .03f), flat, -190 + d * 430, 9, 26, {0}, .7f * expf(-3.5f * d) + .02f};
      for (int k = 0; k < 3; k++) o.col[k] = mix(BLUE[k], WHITE[k], hue); solid(o); o.s = &bot; for (int k = 0; k < 3; k++) o.col[k] = mix(ORANGE[k], MINT[k], hue); solid(o); }
    for (int i = 0; i < 4; i++) { float d = t - (T_HIT + .72f + i * .075f); if (d <= 0) continue; float e = backo(d / .42f); Solid o = {&let[i], 374, 125, 0, 196 + (1 - e) * 80, .98f * (1 + .008f * (t - T_HIT)), .9f * powf(1 - cl(d / .5f), 3), sm(d / .14f), sm((d - .5f) / .8f), -300 + (t - T_HIT - .95f) * 900, 7, 16, {0}, .9f * expf(-7 * d)}; memcpy(o.col, i == 3 ? MINT : WHITE, 12); solid(o); }
    { float d = t - (T_HIT + 1.25f); Solid o = {&st, 374, 45, 0, 320 + 16 * (1 - outq(d / .6f)), .98f * (1 + .008f * (t - T_HIT)), 0, sm(d / .5f), 1, -300 + (d + .1f) * 900, 3, 0, {0}, .25f * expf(-3 * fmaxf(d, 0))}; memcpy(o.col, WHITE, 12); if (d > 0) solid(o); }
    post(t, out, fr); fwrite(out, 1, px, stdout);
  }
  return 0;
}
