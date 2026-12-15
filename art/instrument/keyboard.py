"""The coordinate origin is on the upper front edge of the keyboard."""
from geometry import Parts, Z, O, Vector, bevel, rx, ry, rz
import random

# The four banks of the action leave space for three rear mountings.
BREAKS = (21, 43, 66)
SPACE = 18
PITCH = 13.55
BRACKETS = tuple((i-44) * PITCH + (n-(len(BREAKS)-1)*.5)*SPACE for n, i in enumerate(BREAKS))


def lever_center(i):
    return (i - 43.5) * PITCH


STEP = 23.5
HALF = 26 * STEP
BLACK_OFFSET = {1: -1.65, 3: 1.65, 6: -2.35, 8: 0.0, 10: 2.35}
BLACK_WIDTH = 12.3
HEAD = 55.63
REAR = 150.85
GAP = .94


def layout():
    white = 0
    for i in range(88):
        pitch = 21+i
        pc = pitch % 12
        is_black = pc in BLACK_OFFSET
        seam = white * STEP - HALF
        if is_black:
            center = seam + BLACK_OFFSET[pc]
            limits = (center - BLACK_WIDTH/2, center + BLACK_WIDTH/2)
        else:
            center = seam + STEP/2
            limits = (seam+GAP/2, seam+STEP-GAP/2)
            white += 1
        group = sum(i >= start for start in BREAKS)
        action = lever_center(i) + (group-len(BREAKS)*.5)*SPACE
        yield dict(pitch=pitch, black=is_black, x=round(center, 4),
                   limits=limits, action=round(action, 4))


def keys():
    data = list(layout())
    for i, key in enumerate(data):
        l, r = key["limits"]
        if not key["black"]:
            if i and data[i-1]['black']:
                l = data[i-1]['limits'][1] + .49
            if i < 87 and data[i+1]['black']:
                r = data[i+1]['limits'][0] - .49
        key["stem"] = (round(l, 4), round(r, 4))
    return data


def ebony(k, x):
    # Sloped nose, tapered sides and two rounded shoulders.
    w = BLACK_WIDTH/2
    outline = ((HEAD, -9, w), (HEAD, 0, w), (HEAD+3.89, 9.2, 5.36),
               (HEAD+4.83, 10.8, 5.25), (HEAD+5.92, 11.78, 5.14),
               (HEAD+6.89, 12.32, 5.08), (HEAD+8.48, 12.55, 5.03),
               (REAR, 12.55, 5.03), (REAR, -9, w))
    pts = tuple((s*h, y, z) for s in (-1, 1) for y, z, h in outline)
    n = len(outline)
    profile = [tuple(range(n)), tuple(reversed(range(n, n*2)))]
    for i in range(n):
        j = (i+1) % n
        profile.append((i, i+n, j+n, j))
    # Continue the normal of the sloping nose around the rolled shoulder.
    # A hard break here divides a softbox reflection into horizontal bars.
    coords, normals, faces = bevel(pts, tuple(profile), .67, 4)
    curved = []
    for p, nrm in zip(coords, normals):
        if p.y < HEAD+8.48 and p.z > 8.5 and nrm.y < 0:
            arc = Vector((0, p.y-HEAD-8.48, max(p.z-7.59, 1.93))).normalized()
            nrm = Vector((nrm.x, 0, 0)) + arc * nrm.yz.length
        curved.append(nrm)
    k.append("black", (x, 0, 0), (coords, curved, faces))
    k.box("maple0", (x, (HEAD+REAR)/2, -16.1), (11.7, REAR-HEAD, 14.4), .32)


def natural(k, x, l, r, a, b):
    notch = HEAD-1.05
    points = [(l, 0), (r, 0)]
    if r != b:
        points.extend([(r, notch), (b, notch)])
    points.extend([(b, REAR), (a, REAR)])
    if a != l:
        points.extend([(a, notch), (l, notch)])
    k.shape("white", O - Z*1.02, points, 2.04, 'z', .46, seg=3)
    k.box("return", (x, 2.89, -11.65), (r-l-.07, 1.85, 19.39), .44, seg=3)
    edge = [(l+.085, 3.67), (r-.085, 3.67)]
    if r != b:
        edge.extend([(r-.085, notch), (b-.085, notch)])
    edge.extend([(b-.085, REAR), (a+.085, REAR)])
    if a != l:
        edge.extend([(a+.085, notch), (l+.085, notch)])
    k.shape("ash2", (0, 0, -12.82), edge, 21.56, 'z', .24)


def tail(parts, pins, key, rng, fit):
    a, b = key["stem"]
    i = key["pitch"]-21
    out = key["action"]

    # The lever tapers from the key width to the action spacing.
    center = lever_center(i)
    r = 6.35
    # The outer levers of each group are wider along the back.
    # A small gap at the change of angle leaves room for the rear mounting.
    left = out - r - (4.5 if i in BREAKS else 0)
    right = out + r + (4.5 if i+1 in BREAKS else 0)
    taper = ((a, REAR), (b, REAR), (center+r, 202), (center+r, 253),
             (right, 315), (right, 392), (left, 392),
             (left, 315), (center-r, 253), (center-r, 202))
    wood = 'ash' + str(rng.randrange(4))
    parts.shape(wood, (0, 0, -12.78), taper, 21.55, 'z', .23, seg=1)
    parts.box("maple"+str(rng.randrange(4)), (out, 350+fit.uniform(-.58,.58), 7.8),
              (12.24, 55, 20+fit.uniform(-.41,.41)), .45)
    # The raised balance rail and the mortise for the pin.
    parts.box("maple"+str(rng.randrange(4)), (center, 227.5, .64), (12.7, 51, 5.55), .16)
    pin_y = (240.4 if key['black'] else 215.64) + fit.uniform(-.29,.29)
    pin_x = center + fit.uniform(-.12,.12)
    slots = ((-1.96, -4.7), (1.96, -4.7), (2.35,-4.21), (2.35,4.21),
             (1.96,4.7), (-1.96,4.7), (-2.35,4.21), (-2.35,-4.21))
    parts.shape("feltBlack", (pin_x, pin_y, 3.42), slots, .13, 'z', .045, seg=1)
    for side in (-1,1):
        parts.box("underfelt",(pin_x+side*1.98,pin_y,3.52),(.82,8.94,.33),.16, seg=1)
    pin_height = (1.82 if key['black'] else 1.21) + fit.uniform(-.34,.34)
    pins.lathe('nickel', (pin_x, pin_y, pin_height), ((0,1.61), (4,1.61),
               (4.48,1.54), (4.91,1.33), (5.22,.99), (5.41,.72), (5.58,.29)), Z, 20)
    # The regulation screw turns with its tail. The short ridge catches a highlight.
    parts.rod("brass", (out,332,12), (out,332,44), 1.37, 12)
    parts.lathe("agedGold", (out,332,17), ((0,1.86), (1.37,1.86), (1.68,1.4)), Z, 10)
    parts.lathe("capstan", (out,332,40), ((0,1.42), (.4,1.82), (1.02,1.82), (1.28,1.6),
                (1.8,2.45), (4.77,2.45), (5.52,2.1), (5.87,1.1)), Z, 12)
    cross = rz(fit.uniform(-70,70)) @ Vector((2.49,0,0))
    pivot = Vector((out,332,43.18))
    parts.rod("iron", pivot-cross, pivot+cross, .72, 6)


def make_keyboard():
    caps, tails, pins = Parts("Keys"), Parts("Levers"), Parts("Balance pins")
    rng = random.Random(113101)
    fit = random.Random(3415)
    for i, key in enumerate(keys()):
        caps.index = tails.index = i
        caps.tag = tails.tag = 1
        # Small differences in levelling are most visible as breaks in a
        # long reflected highlight. Keep the nominal centres for the rig.
        pivot = Vector((key["x"], 110, 0))
        roll = ry(fit.uniform(-.38,.38)) @ rx(fit.uniform(-.073,.073))
        caps.place(pivot-roll@pivot,roll)
        if key["black"]:
            ebony(caps, key["x"])
        else:
            natural(caps, key["x"], *key["limits"], *key["stem"])
        tail(tails, pins, key, rng, fit)
    return caps, tails, pins
