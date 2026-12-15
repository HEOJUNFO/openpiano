"""A separate wippen and hammer assembly for each of the 88 keys."""
from math import sin, cos, pi
import random
from geometry import Parts, rx, ry, rz, Vector
from keyboard import BRACKETS, keys


def wippen(a, m, check_wood, variation, rng):
    # The key lifts this lever through its capstan screw.
    a.shape(m, (0,0,0), ((316.9,63.8), (317.43,66.39), (319.1,69.15),
            (321.2,70.43), (323,70.9), (386,71), (396,67), (394,56), (374,55),
            (369,57), (338,57), (338,49), (324,49), (324,57), (321.33,57.44),
            (319.03,59), (317.49,61.3)), 10.96, rad=.68)
    a.box("underfelt", (0,331,47.4), (9.72,13.9,3.41), .45)
    a.box("feltBlack", (0,332.6,45.8), (9.26,11.4,.89), .2)

    # Backcheck block, its felt and the wire that supports it.
    check = ((-5,-16.15), (-5,10), (-4.56,12.1), (-3.7,13.65), (-2.4,14.7),
             (-.5,15.16), (5.9,15.16), (5.9,-15.2))
    rot = rz(rng.uniform(-1.55,1.55)) @ ry(rng.uniform(-1,1)) @ rx(11.9+variation*1.55)
    center = Vector((rng.uniform(-.28,.28),303.4+variation*.61,142.25+rng.uniform(-.95,.95)))
    a.shape(check_wood, center, check, 10.04, rad=.53, rot=rot, seg=3)
    a.box("underfelt", center + rot @ Vector((0,7.24,.01)), (10.06,3.9,31.18), .4, rot=rot)
    a.box("leather", center + rot @ Vector((0,9.37,.02)), (9.89,.91,30.85), .31, rot=rot)
    a.rod("rod", (0,331,67), (0,306.3,128.3), 1.09, 10)

    # The end of the bridle strap is round. The bent wire wraps around it.
    outline = ((-2.3,10.9), (2.3,10.9), (3.15,-3.2), (2.98,-5.4),
               (2.12,-6.74), (.89,-7.54), (-.89,-7.54), (-2.12,-6.74),
               (-2.98,-5.4), (-3.15,-3.2))
    # The leather tabs bend independently around the wire eyes. Rotate
    # about the eye so the free ends don't make a mechanically straight line.
    fold = rz(rng.uniform(-9,9)) @ ry(variation*6.7) @ rx(-38.5+rng.uniform(-7,8))
    a.shape("tab", (-3.64,312,108.1+variation*.54), outline, 1.07, 'y', .23, fold)
    a.box("underfelt", (-3.65,329.5,124.4), (6.24,29.1,1.18), .24, rx(25.3))
    a.wire("nickel", [(-2.41,326,69), (-2.58,313,103), (-1.78,312.23,106.5),
           (-.39,311.2,108.24), (-.18,310.38,109.6), (-1.12,310,110.4),
           (-5.95,310.1,110.4), (-7,310.55,109.94), (-7.25,311.45,108.3),
           (-6.62,312.5,107.3)], .725, 8)

    # The jack and its return spring sit behind the two wires.
    a.shape("walnut", (0,0,0), ((337,73),(341,81),(352,82),(355,143),
            (362,143),(361,73),(355,70)), 7.86, rad=.56)
    a.rod("nickel", (-5.25,355,74), (5.25,355,74), 1.13, 8)
    a.box("beech", (0,356,72), (9.87,12,6.8), .37)


def hammer(h, index, variation):
    # The shank, butt, catcher and felt head pivot as one piece.
    h.box("walnut", (0,356.5,151.4), (10.21,19.1,23.55), 2.03, rot=rx(6))
    h.box("feltBlack", (0,352.9,141.2), (10.6,15.2,6), 1.22)
    h.rod("dowel", (0,350.64,156), (0,325.9,276.4), 2.66, 10)
    h.rod("beech", (0,352,158.4), (0,318.2,147.8), 2.2, 10)
    h.box("maple3", (0,322,151.5), (10.26,11.55,24.3), .91, rot=rx(15.7))
    h.box("leather", (0,314.8,149.8), (10.26,5.32,22.25), .92, rot=rx(15.7))
    h.rod("iron", (-5.65,357,150.1), (5.65,357,150.1), 1.5, 10)

    # The felt narrows towards the treble. The core is visible at the nose.
    bass = 1 - index/87
    high = 12.5+bass*3.3
    width = 10.54+bass*.95
    z = 274.72+variation*.61
    origin = h.origin.copy()
    pivot = Vector((0,311,z))
    h.place(origin + pivot - rx(14.5) @ pivot, rx(14.5))
    h.shape('beech', (0,0,z), ((311,-5.7), (311,5.33), (346,7.12),
            (365,6.7), (369,1.6), (367,-4.63), (355,-8.85), (338,-7.02)),
            width, rad=.47, rot=rx(0), seg=2)
    h.shape("underfelt", (0,0,z), ((345,5.6), (351,10.24), (367,9.14), (372,4),
            (373,-4), (361,-10.15), (350,-8.82)), width+.13, rad=.65)
    outline = [(335,6.3), (340,high-.5), (351,high+1.5), (363,high+1.05)]
    for j in range(1,11):
        t = pi/2 - pi * j/11
        outline.append((363+19.25*cos(t), (high+1.05)*sin(t)))
    outline.extend([(363,-high), (348,-high+1.24), (339,-6.6), (348,-7.95),
                    (362,-9), (370,-5.4),(371,1.2),(366,7.35),(349,8.5)])
    h.shape("felt", (0,0,z), outline, width+.28, rad=.73, seg=2)


def support(s, x, end=False):
    s.place((x,0,0))
    # Mount the casting behind the wippens, directly on the rear rail.
    # The key tails can turn freely across the whole key bed.
    s.shape("bracket", (0,0,0), ((381,110),(405,110),(412,160),(411,297),
            (403,297),(394,230),(327,234),(321,216),(344,202),(382,196),
            (388,153),(380,140)), 11.5, rad=2.1, seg=3)
    s.box("bracket",(0,379,151), (13,42,22), 4, rx(-8))
    s.rod("rim",(0,315,201), (0,315,251), 6.83, 8, .56)
    s.rod("chrome", (0,307,220), (0,320,220), 3.27, 12, .52)
    if end:
        s.rod("iron", (0,313,8), (0,313,214), 5.6, 14, .46)
        s.rod("pin", (0,313,176), (0,313,193), 7.3, 12, .51)
        s.rod("iron",(0,313,195), (0,313,204), 9.13, 16, .8)
    s.place()


def rails(s):
    s.box("bracket", (0,393,123), (1270,35,21.2), 1.4)
    s.box("iron", (0,383.7,143.2), (1271,24,12.7), 1.5)
    s.box("feltBlack", (0,394,67), (1262,10,11), .68)
    s.box("walnut", (0,361,119.2), (1254,14,11), .66)
    s.box("iron", (0,366,205), (1280,14,10), 2.)
    posts = (-644, *BRACKETS, 644)
    for x in posts:
        support(s, x, abs(x)>500)
    # Machined cylindrical brushed-metal hammer rest rail with brass trim beads
    # and felt cushion along its rear edge.
    s.rod("rail", (-656.5, 309, 221), (656.5, 309, 221), 11.4, 28, .8)
    s.rod("agedGold", (-656.5, 298.8, 211.2), (656.5, 298.8, 211.2), 1.65, 20, .3)
    s.rod("agedGold", (-656.5, 299.6, 230.2), (656.5, 299.6, 230.2), 1.25, 18, .25)
    s.box("ebony", (0,316,208), (1310,18,5.5), 1.15, seg=4)
    s.box("lining", (0,326,225), (1297,7,27), 1.18, rx(-8),seg=3)
    s.box("lining", (0,317,233.8), (1294,21,2.7), .87, seg=3)
    # The upper trim holds the damper guide above the felt hammer heads.
    s.box("ebony", (0,369,321), (1322,39,12), 2.62,seg=4)
    s.rod("agedGold", (-658, 349.6, 321), (658, 349.6, 321), 1.45, 16, .3)
    s.box("felt", (0,390,307), (1322,6,28), .39)
    s.box("leather", (0,388,319), (1322,2,8), .35)
    s.box("rim", (0,362,327), (1319,18,3.6), .94,seg=3)
    for x in posts:
        # Machined brushed-brass collar rings and turned knurled action nuts.
        s.rod("agedGold", (x-7.5, 309, 221), (x+7.5, 309, 221), 12.6, 28, 1.1)
        s.rod("rim", (x-4.2, 309, 221), (x+4.2, 309, 221), 13.05, 28, .6)
        s.lathe("agedGold", (x, 297.2, 221), (
            (0, 6.2), (1.8, 6.6), (3.6, 6.6), (4.6, 5.8), (5.8, 5.8),
            (6.8, 4.9), (7.6, 2.2), (7.9, 0.2)), (0, -1, 0), 28)
        s.rod("rim", (x, 293.8, 221), (x, 292.1, 221), 4.1, 20, .35)
        s.rod("agedGold", (x,363,298),(x,363,328), 4.8,16,.52)
        s.rod("brass", (x,363,325),(x,363,331), 5.6,18,.45)
    for x in (-576,-409,-167,38,295,486,585):
        s.rod("rod",(x,316,200),(x,316,211),2.93,12,.41)
        s.rod("walnut",(x,316,197),(x,316,201),4.83,10,.26)


def make_action():
    s, j, h = Parts("Rails"), Parts("Wippens"), Parts("Hammers")
    rails(s)
    rng = random.Random(883)
    trim = random.Random(409)
    for i, key in enumerate(keys()):
        v = rng.uniform(-1,1)
        x = key["action"]+v*.21
        j.index = h.index = i
        j.tag = 2
        h.tag = 3
        j.place((x,0,0))
        h.place((x,0,0))
        s.place((x,0,0))
        wippen(j, "maple"+str(rng.randrange(4)), "beech"+str(trim.randrange(4)), v, trim)
        hammer(h, i, v)
        s.rod("walnut", (0,391,73), (0,391,83), 3.3, 10)
        s.box("leather",(0,373,150.2),(8.8,21,14.7),1.48)
        s.rod("iron",(0,360,113),(0,360,140),2.2,10)
        coil = [(1.94*cos(t*.77), 344+1.94*sin(t*.77), 69.5+.258*t) for t in range(54)]
        s.wire("rod",coil,.287,5)
        if i < 68:
            s.rod("rod", (0,386,83), (0,396,258), 1.17, 8)
            s.box("walnut", (0,402,249), (10.66,11.3,31.2), 1,rx(1.5))
            s.box("felt", (0,411.2,249), (10.4,8.81,31.05), 1.16)
    return s,j,h
