"""
KAREEM letterforms, traced from the reference image (2720 x 1530 pixel space).

Every visible edge was measured from the reference (per-row edge runs of the
glass letters, occlusion by the portrait excluded).  Parts hidden behind the
portrait in the reference (most of R, the stem of the first E, the lower right
of A) are reconstructed from the same type system:

  cap height 286 -> 1122 (836 px), stems ~153 px, horizontal bars ~160-164 px.

Each letter is a list of polygons (outer, then holes) in reference pixels.
Holes are subtracted.  Corner rounding is applied at rasterisation time.
"""

Y0, Y1 = 286.0, 1122.0          # cap top / baseline in reference pixels


def _line_x(p, q, y):
    """x on the line through p, q at height y"""
    (x0, y0), (x1, y1) = p, q
    return x0 + (x1 - x0) * (y - y0) / (y1 - y0)


def letter_K():
    # stem 57-210; upper arm edges: left (298,300)->(224,540), right (449,300)->(369,540)
    al = lambda y: 298 + (224 - 298) * (y - 300) / 240.0
    ar = lambda y: 449 + (369 - 449) * (y - 300) / 240.0
    # lower leg: right edge (331,700)->(446,1040) ; left edge (224,840)->(287,1100)
    lr = lambda y: 331 + (427 - 331) * (y - 700) / 320.0
    ll = lambda y: 224 + (287 - 224) * (y - 840) / 260.0
    # upper notch apex where arm-left meets stem-right (x=210)
    y_un = 300 + (298 - 211) * 240.0 / (298 - 224)
    # right notch: arm-right meets leg-right
    # solve ar(y) = lr(y)
    # ar: 449 - (80/240)(y-300) ; lr: 331 + (115/340)(y-700)
    a1, b1 = -80 / 240.0, 449 + 80 / 240.0 * 300
    a2, b2 = 96 / 320.0, 331 - 96 / 320.0 * 700
    y_rn = (b2 - b1) / (a1 - a2)
    x_rn = a1 * y_rn + b1
    # lower notch apex where leg-left meets stem-right (x=210)
    y_ln = 840 + (211 - 224) * 260.0 / (287 - 224)
    outer = [
        (57, Y0), (211, Y0), (211, y_un), (al(Y0), Y0), (ar(Y0), Y0),
        (x_rn, y_rn), (lr(Y1), Y1), (ll(Y1), Y1), (211, y_ln), (211, Y1), (57, Y1),
    ]
    return [outer], []


def letter_A():
    # symmetric flat-top A, axis x ~ 657.5
    l = lambda y: 542 + (467 - 542) * (y - 300) / 660.0      # outer left edge
    r = lambda y: 776 + (811 - 776) * (y - 300) / 320.0      # outer right edge
    outer = [(l(Y0), Y0), (r(Y0), Y0), (r(Y1), Y1), (l(Y1), Y1)]
    # counter: apex (657,482); left edge (651,500)->(627,820); right (663,500)->(692,820)
    cl = lambda y: 651 + (627 - 651) * (y - 500) / 320.0
    cr = lambda y: 663 + (692 - 663) * (y - 500) / 320.0
    c_top, c_bot = 476.0, 834.0
    counter = [(cl(c_top), c_top), (cr(c_top), c_top), (cr(c_bot), c_bot), (cl(c_bot), c_bot)]
    # lower opening between legs: left edge (617,1000)->(610,1060), mirrored about the axis
    ax = 657.5
    ol = lambda y: 617 + (610 - 617) * (y - 1000) / 60.0
    orr = lambda y: 2 * ax - ol(y)
    o_top = 990.0
    opening = [(ol(o_top), o_top), (orr(o_top), o_top), (orr(Y1 + 40), Y1 + 40), (ol(Y1 + 40), Y1 + 40)]
    return [outer], [counter, opening]


def letter_R():
    # visible in the reference: stem 900-1053, top bar 286-450, counter left edge
    # 1053 / top 450, slot between stem and leg 1053-1103 from y~775 down.
    # reconstructed (hidden behind the head): bowl right edge 1392, counter to
    # 1226, bowl bar 617-775, leg inner edge vertical at 1103 and outer edge
    # flaring from the waist (1318, 792) to the foot (1436, 1122). The width is
    # chosen so the R-E spacing matches the visible letter spacing.
    import math
    bowl_r = 1392.0
    rad = 172.0
    pts = [(900, Y0)]
    cx, cy = bowl_r - rad, Y0 + rad
    for i in range(0, 17):
        a = -math.pi / 2 + (math.pi / 2) * i / 16.0
        pts.append((cx + rad * math.cos(a), cy + rad * math.sin(a)))
    # right side of the bowl curving into the waist
    rad2 = 162.0
    cx2, cy2 = bowl_r - rad2, 622.0
    for i in range(0, 13):
        a = (math.pi / 2) * 0.66 * i / 12.0
        pts.append((cx2 + rad2 * math.cos(a), cy2 + rad2 * math.sin(a)))
    pts.append((1318, 792))
    pts.append((1436, Y1))
    pts.append((1103, Y1))
    pts.append((1103, 775))
    pts.append((1053, 775))
    pts.append((1053, Y1))
    pts.append((900, Y1))
    outer = pts
    crad = 62.0
    c = [(1053, 450)]
    cr = 1226.0
    ccx, ccy = cr - crad, 450 + crad
    for i in range(0, 9):
        a = -math.pi / 2 + (math.pi / 2) * i / 8.0
        c.append((ccx + crad * math.cos(a), ccy + crad * math.sin(a)))
    ccy2 = 617 - crad
    for i in range(0, 9):
        a = (math.pi / 2) * i / 8.0
        c.append((ccx + crad * math.cos(a), ccy2 + crad * math.sin(a)))
    c.append((1053, 617))
    return [outer], [c]


def _letter_E(dx):
    # E2 measured: stem 1835-1989; top arm 286-455 to 2137; middle 617-777 to 2129; bottom 960-1122 to 2149
    s0, s1 = 1835 + dx, 1989 + dx
    outer = [
        (s0, Y0), (2137 + dx, Y0), (2137 + dx, 455), (s1, 455), (s1, 617), (2129 + dx, 617),
        (2129 + dx, 777), (s1, 777), (s1, 960), (2149 + dx, 960), (2149 + dx, Y1), (s0, Y1),
    ]
    return [outer], []


def letter_E1():
    return _letter_E(-357)


def letter_E2():
    return _letter_E(0)


def letter_M():
    # outer 2189-2663; top notch V from (2365,286)/(2487,286) to apex ~ (2424,650)
    # notch sides: left (2365,300)->(2418,620) ; right (2487,300)->(2433,620)
    nl = lambda y: 2365 + (2418 - 2365) * (y - 300) / 320.0
    nr = lambda y: 2487 + (2433 - 2487) * (y - 300) / 320.0
    # apex: nl(y) = nr(y)
    a1, b1 = 53 / 320.0, 2365 - 53 / 320.0 * 300
    a2, b2 = -54 / 320.0, 2487 + 54 / 320.0 * 300
    y_ap = (b2 - b1) / (a1 - a2)
    x_ap = a1 * y_ap + b1
    # lower slots: diagonal left edge (2338,760)->(2377,960); right edge (2510,760)->(2474,960)
    dl = lambda y: 2338 + (2377 - 2338) * (y - 760) / 200.0
    dr = lambda y: 2510 + (2474 - 2510) * (y - 760) / 200.0
    yl = 760 + (2322 - 2338) * 200.0 / (2377 - 2338)   # where dl meets x=2322
    yr = 760 + (2528 - 2510) * 200.0 / (2474 - 2510)   # where dr meets x=2528
    v_bot = 972.0
    outer = [
        (2189, Y0), (nl(Y0), Y0), (x_ap, y_ap), (nr(Y0), Y0), (2663, Y0), (2663, Y1),
        (2528, Y1), (2528, yr), (dr(v_bot), v_bot), (dl(v_bot), v_bot), (2322, yl), (2322, Y1), (2189, Y1),
    ]
    return [outer], []


LETTERS = [
    ('K', letter_K), ('A', letter_A), ('R', letter_R),
    ('E', letter_E1), ('E', letter_E2), ('M', letter_M),
]

# Corner rounding radii (reference pixels): convex corners, concave corners
ROUND_CONVEX = 14.0
ROUND_CONCAVE = 5.0
