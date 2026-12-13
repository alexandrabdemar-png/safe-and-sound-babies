"""Hand-drawn style push-walker illustration matching the hd-*.png category icons:
fine slate-blue pencil lines on transparent, doubled wobbly strokes, light hatching."""
import math, random, sys
import cairocffi as cairo

random.seed(7)
S = 1024  # draw at 1024, matches hd-babyfood.png size
INK = (164 / 255, 180 / 255, 198 / 255)

surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S)
ctx = cairo.Context(surf)
ctx.set_line_cap(cairo.LINE_CAP_ROUND)
ctx.set_line_join(cairo.LINE_JOIN_ROUND)


def wobble_path(pts, amp=1.6, passes=2, width=2.6, alpha=0.95):
    """Stroke a polyline as 2 slightly offset, jittered pencil passes."""
    for p in range(passes):
        ox, oy = random.uniform(-1.2, 1.2), random.uniform(-1.2, 1.2)
        ctx.set_source_rgba(*INK, alpha * (1 if p == 0 else 0.55))
        ctx.set_line_width(width * (1 if p == 0 else 0.7))
        ctx.new_path()
        for i, (x, y) in enumerate(pts):
            jx = x + ox + random.uniform(-amp, amp) * 0.5
            jy = y + oy + random.uniform(-amp, amp) * 0.5
            (ctx.move_to if i == 0 else ctx.line_to)(jx, jy)
        ctx.stroke()


def seg(a, b, n=None, **kw):
    n = n or max(2, int(math.dist(a, b) / 14))
    wobble_path([(a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n) for t in range(n + 1)], **kw)


def ellipse(cx, cy, rx, ry, a0=0, a1=2 * math.pi, rot=0, **kw):
    n = max(12, int((rx + ry) * abs(a1 - a0) / 18))
    pts = []
    for i in range(n + 1):
        t = a0 + (a1 - a0) * i / n
        x, y = rx * math.cos(t), ry * math.sin(t)
        pts.append((cx + x * math.cos(rot) - y * math.sin(rot), cy + x * math.sin(rot) + y * math.cos(rot)))
    wobble_path(pts, **kw)


def rrect(x, y, w, h, r, **kw):
    pts = []
    corners = [(x + w - r, y + r, -math.pi / 2, 0), (x + w - r, y + h - r, 0, math.pi / 2),
               (x + r, y + h - r, math.pi / 2, math.pi), (x + r, y + r, math.pi, 1.5 * math.pi)]
    for cx, cy, a0, a1 in corners:
        for i in range(7):
            t = a0 + (a1 - a0) * i / 6
            pts.append((cx + r * math.cos(t), cy + r * math.sin(t)))
    pts.append(pts[0])
    dense = []
    for a, b in zip(pts, pts[1:]):
        n = max(1, int(math.dist(a, b) / 14))
        dense += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n)]
    dense.append(pts[-1])
    wobble_path(dense, **kw)


def hatch(x0, y0, x1, y1, step=11, angle=-0.9, clip=None, alpha=0.35):
    """Light diagonal shading inside a box (optionally clipped by a predicate)."""
    ctx.set_line_width(1.3)
    dx, dy = math.cos(angle), math.sin(angle)
    span = (x1 - x0) + (y1 - y0)
    for k in range(0, int(span * 1.5), step):
        sx = x0 + k
        pts = []
        for t in range(0, int(span * 2), 6):
            x, y = sx + dx * t - 0.0, y1 + dy * t
            if x0 <= x <= x1 and y0 <= y <= y1 and (clip is None or clip(x, y)):
                pts.append((x, y))
            elif pts:
                break
        if len(pts) > 2:
            ctx.set_source_rgba(*INK, alpha * random.uniform(0.6, 1))
            ctx.new_path()
            ctx.move_to(*pts[0])
            ctx.line_to(*pts[-1])
            ctx.stroke()



# Panel front face as a quad (top tilted back), mapped from unit coords.
A, B, C, D = (392, 318), (650, 300), (700, 650), (336, 668)
def P(u, v):
    top = (A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u)
    bot = (D[0] + (C[0] - D[0]) * u, D[1] + (C[1] - D[1]) * u)
    return (top[0] + (bot[0] - top[0]) * v, top[1] + (bot[1] - top[1]) * v)
def poly_uv(uvs, **kw):
    pts = [P(u, v) for u, v in uvs]
    dense = []
    for a, b in zip(pts, pts[1:]):
        n = max(1, int(math.dist(a, b) / 12))
        dense += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n) for k in range(n)]
    dense.append(pts[-1]); wobble_path(dense, **kw)
def ell_uv(cu, cv, ru, rv, **kw):
    poly_uv([(cu + ru * math.cos(t * 2 * math.pi / 28), cv + rv * math.sin(t * 2 * math.pi / 28)) for t in range(29)], **kw)
def rrect_uv(u0, v0, u1, v1, r=0.03, **kw):
    pts = []
    for cu, cv, a0 in ((u1 - r, v0 + r, -90), (u1 - r, v1 - r, 0), (u0 + r, v1 - r, 90), (u0 + r, v0 + r, 180)):
        for i in range(6):
            t = math.radians(a0 + 90 * i / 5); pts.append((cu + r * math.cos(t), cv + r * 1.1 * math.sin(t)))
    poly_uv(pts + [pts[0]], **kw)

# ── Handle: two rods rising back from the panel top, bar across ──────────
TL, TR = (318, 168), (586, 150)
seg((404, 322), TL, width=2.8); seg((420, 320), (334, 168), width=1.8, alpha=0.7)
seg((636, 304), TR, width=2.8); seg((652, 302), (602, 150), width=1.8, alpha=0.7)
def curve(p0, p1, p2, n=30, **kw):
    wobble_path([((1-t)**2*p0[0]+2*(1-t)*t*p1[0]+t*t*p2[0], (1-t)**2*p0[1]+2*(1-t)*t*p1[1]+t*t*p2[1]) for t in [i/n for i in range(n+1)]], **kw)
# rounded tube grip bar: rods curve into a bar that bows upward
curve(TL, (300, 118), (380, 112), width=2.8); curve((TL[0]+16, TL[1]+2), (318, 132), (384, 128), width=1.8, alpha=0.7)
curve(TR, (604, 98), (528, 100), width=2.8); curve((TR[0]+16, TR[1]+2), (610, 116), (530, 116), width=1.8, alpha=0.7)
seg((380, 112), (528, 100), width=2.8); seg((384, 128), (530, 116), width=1.8, alpha=0.7)
for g in range(6):
    gx = 400 + g * 22
    ellipse(gx, 114 - g * 1.6, 4, 9, width=1.2, alpha=0.55)

# ── Panel: front face + side thickness ──────────────────────────────────
poly_uv([(0, 0), (1, 0), (1, 1), (0, 1), (0, 0)], width=2.8)
poly_uv([(0.05, 0.05), (0.95, 0.05), (0.95, 0.95), (0.05, 0.95), (0.05, 0.05)], width=1.4, alpha=0.55)
seg(B, (690, 316), width=2.4); seg((690, 316), (742, 660), width=2.4); seg(C, (742, 660), width=2.2)
hatch(652, 300, 744, 662, step=11, alpha=0.3, clip=lambda x, y: (x - 650) * 350 > (y - 300) * 50 - 2000 and x < 690 + (y - 316) * 0.151)
# rainbow + cloud, big button, small buttons, piano keys, rollers
for r in (0.17, 0.13, 0.09):
    poly_uv([(0.3 + r * math.cos(t), 0.26 + r * 0.9 * math.sin(t)) for t in [math.pi + k * math.pi / 14 for k in range(15)]], width=1.8, alpha=0.85)
ell_uv(0.2, 0.28, 0.07, 0.04, width=1.5, alpha=0.75); ell_uv(0.27, 0.29, 0.06, 0.035, width=1.5, alpha=0.75)
ell_uv(0.72, 0.24, 0.13, 0.11, width=2.4); ell_uv(0.72, 0.24, 0.085, 0.07, width=1.5, alpha=0.7)
for cu, cv in ((0.58, 0.47), (0.72, 0.5), (0.86, 0.44)):
    ell_uv(cu, cv, 0.045, 0.04, width=1.8)
for i in range(6):
    u = 0.12 + i * 0.075
    rrect_uv(u, 0.56, u + 0.062, 0.74, r=0.015, width=1.5, alpha=0.85)
for cu in (0.3, 0.5, 0.7):
    rrect_uv(cu - 0.085, 0.8, cu + 0.085, 0.92, r=0.02, width=1.8)
    for k in range(3):
        poly_uv([(cu - 0.05 + k * 0.05, 0.815), (cu - 0.05 + k * 0.05, 0.905)], width=1.0, alpha=0.5)

# ── Base in perspective ──────────────────────────────────────────────────
F1, F2, R1, R2 = (238, 770), (820, 744), (330, 690), (760, 676)
seg(D, F1, width=2.6); seg(C, F2, width=2.6)
seg(F1, F2, width=2.8); seg((F1[0], F1[1] + 30), (F2[0], F2[1] + 30), width=2.4)
seg(F1, (F1[0], F1[1] + 30), width=2.2); seg(F2, (F2[0], F2[1] + 30), width=2.2)
seg(F2, (848, 716), width=2.0, alpha=0.8); seg((848, 716), (848, 744), width=1.8, alpha=0.7)
seg((848, 744), (F2[0], F2[1] + 30), width=1.8, alpha=0.7)
hatch(240, 772, 818, 800, step=10, alpha=0.28)

def wheel(cx, cy, r, squash=0.55):
    ellipse(cx, cy, r * squash, r, width=2.8)
    ellipse(cx, cy, r * squash * 0.8, r * 0.82, width=1.5, alpha=0.6)
    ellipse(cx, cy, r * squash * 0.28, r * 0.28, width=2.0)
    for k in range(5):
        t = k * 2 * math.pi / 5 + 0.3
        seg((cx + r * squash * 0.28 * math.cos(t), cy + r * 0.28 * math.sin(t)),
            (cx + r * squash * 0.8 * math.cos(t), cy + r * 0.82 * math.sin(t)), width=1.2, alpha=0.5)
    for k in range(16):
        t = k * 2 * math.pi / 16
        seg((cx + r * squash * 0.92 * math.cos(t), cy + r * 0.92 * math.sin(t)),
            (cx + r * squash * math.cos(t), cy + r * math.sin(t)), n=2, width=1.1, alpha=0.6)
wheel(872, 768, 72, 0.5)   # far-right rear (behind)
wheel(232, 812, 82)        # near-left
wheel(806, 796, 76)        # near-right
# soft ground shadow
ctx.set_source_rgba(*INK, 0.10)
ctx.save()
ctx.translate(512, 872)
ctx.scale(1, 0.14)
ctx.arc(0, 0, 360, 0, 2 * math.pi)
ctx.restore()
ctx.fill()

out = sys.argv[1]
surf.write_to_png(out)
print("wrote", out)
