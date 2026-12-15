"""Upright cabinet, sand-cast iron frame, and steel tuning pins."""
from geometry import Parts, Y, Vector, rx, ry
from keyboard import BRACKETS, BREAKS, keys
import random
from math import cos, sin, radians


def bolt(s, x, z, rng, y=425, radius=5.6):
    s.rod("iron", (x,y+3,z), (x,y-1,z), radius+1.15, 16, .42)
    s.lathe("rod", (x,y,z), ((0,radius), (2.73,radius), (4.32,radius*.75),
            (4.7,radius*.28)), -Y, 16)
    s.box("pin", (x,y-4.41,z), (radius*1.28,.61,1.04), .19, ry(rng.uniform(-58,75)))


def iron_frame(s):
    # Cast ribs sit in the spaces between groups of strings.
    s.box("plate", (0,455,203), (1342,41,620), 8.6, seg=5)
    s.box("rib", (0,435,494), (1334,22,24), 5.5, seg=4)
    s.box("plate", (0,427,481), (1326,15,6), 2.44, seg=4)
    for x in (-656,656):
        s.box("plate", (x,423,288), (29,35,384), 6, seg=4)
    for x in BRACKETS:
        s.box("rib", (x,422,340), (15,36,290), 5.2, seg=5)
        s.box("plate", (x,422,474), (21,38,29), 6.4, seg=5)
    rng = random.Random(11831)
    for x in (-615,-426,-229,-24,145,371,605):
        bolt(s,x,494,rng,424,6.24)
    # Pressure bar, guide pins and a narrow strip of emerald felt.
    s.box("underfelt", (0,419,353), (1287,8,20), 1.91)
    for a,b in zip((-641,*BRACKETS),(*BRACKETS,641)):
        center=(a+b)/2
        s.rod("brass", (a+11,408,355),(b-11,408,355),6.2,24,.95)
        for x in (a+41,center,b-41):
            s.rod("agedGold",(x,419,354),(x,397,354),3.1,14,.58)
            bolt(s,x,355,rng,401,3.73)


def strings(s):
    rng = random.Random(7823)
    for i, key in enumerate(keys()):
        x = key["action"]
        if i < BREAKS[0]:
            offsets = (0,) if i<7 else (-2.3,2.3)
            wire = "copper"
            radius = 1.04-.014*i
        else:
            offsets = (-3.19,0,3.19)
            radius = .48-.0012*i
            wire = "wire"
        for n,d in enumerate(offsets):
            # Stagger successive pins while keeping each unison together.
            a = x + d
            # Narrow the pin field near each brace to clear the cast ribs.
            group = sum(i >= j for j in BREAKS)
            left, right = (0, *BREAKS)[group], (*BREAKS, 88)[group] - 1
            phase = (i-left)/(right-left)
            drift = (-16 if not group else 6) - 12*phase
            if group == len(BREAKS):
                drift += 13*phase
            b = x + drift + (n-(len(offsets)-1)*.5)*4.25 + rng.uniform(-.12,.12)
            z = 465 - n*31 - 14*(i%2) - (x+616)*.009 + rng.uniform(-.49,.49)
            end = Vector((b,410,z))
            midway = Vector((a,417.9,286))
            # Overstrung bass copper strings fan diagonally across the lower harp.
            bass_fan = (155 - 4.8*i) if i < BREAKS[0] else 0
            start = Vector((a+(a-b)*1.58 + bass_fan, 416.9, 132))
            s.rod(wire,start,midway,radius,8)
            s.rod(wire,midway,end,radius,8)
            s.rod("capstan",(b,435,z),(b,427,z),5.98,12,.28)
            s.rod("pin",(b,429,z),(b,411,z),3.64,12,.4)
            s.lathe("rod",(b,429,z),((0,4.92),(.97,5.06),(1.8,4.35)), -Y,12)
            for k in range(3):
                y = 410 + 1.1*k
                s.lathe("rod", (b,y,z), ((0,3.93),(.43,4.21),(.93,3.91)), -Y,10)
            s.box("iron",(b,406,z),(5.31,9.56,5.31),.71,ry(rng.uniform(-44,44)),seg=2)
            s.rod("rod",(b,401.25,z),(b,400.6,z),1.67,12,.28)


def cabinet(s):
    # Straight side cheeks protect the key bed. The upper front panel is off.
    s.box("shadow", (0,227,-54), (1325,459,60), 3.5)
    s.box("ebony", (0,24,-45), (1356,64,41), 6, seg=6)
    # Fine satin-brass inlay pinstripe along the front keyslip lip.
    s.rod("agedGold", (-672,-7.6,-30), (672,-7.6,-30), 1.55, 16, .4)
    s.box("lacquer", (0,26,-69), (1357,69,9), 2.6, seg=4)
    s.box("ebony", (0,32,-93), (1359,60,41), 3.2, seg=4)
    s.box("satin", (0,445,-365), (1418,144,572), 5)
    s.box("ebony", (0,428,-688), (1426,177,92), 4)
    s.box("satin", (0,517,112), (1407,108,828), 3.7)
    s.box("ebony", (0,461,526), (1436,208,25), 3.41, seg=4)
    s.box("bracket", (0,421,81), (1305,29,219), 3)
    s.box("shadow", (0,388,14), (1272,18,49), 3)
    for sign in (-1,1):
        s.box("satin", (sign*698,445,-107), (41,252,1287), 5, seg=4)
        s.box("lacquer", (sign*649,151,-25.5), (69,310,81), 5.2, seg=5)
        # Architectural stepped-chamfer modern console cheek (no curved scoop).
        side = ((-9,-117),(-9,-8),(-5,14),(10,26),(164,26),
                (276,204),(276,520),(499,520),(499,-117))
        s.shape("cheek", (sign*698,0,0), side, 44, rad=5.5, seg=5)
        # Subtle recessed satin-brass chamfer trim along the cheek shoulder.
        s.rod("agedGold", (sign*675, 165, 29), (sign*675, 274, 203), 1.85, 14, .45)
        s.rod("agedGold", (sign*675, 274, 203), (sign*675, 274, 515), 1.85, 14, .45)
        s.rod("agedGold", (sign*675, 10, 27), (sign*675, 165, 29), 1.85, 14, .45)
        s.box("satin", (sign*652,52,-430), (54,71,635), 4.9, seg=4)
        s.box("lacquer",(sign*653,268,-735),(62,511,42),4.1,seg=4)
    # The lid opens around a straight pin hinge along the back of the case.
    hinge = Vector((0,557,541))
    tilt = rx(-14)
    s.box("ebony",hinge+tilt@Vector((0,-128,7.2)),(1447,279,21),4,tilt,seg=6)
    s.box("lacquer",hinge+tilt@Vector((0,-260,2)),(1449,22,21),4,tilt,seg=6)
    for x in (-578,-246,246,578):
        s.rod("agedGold", (x-33,557,541), (x+33,557,541), 4.9, 22, .41)
    for x in (-677,677):
        s.rod("iron", (x,412,538), (x,375,580), 3.6, 16)
        s.rod("agedGold", (x-5,412,538), (x+5,412,538), 4.53,16,.6)


def room(s):
    s.box("shadow",(0,0,-788),(8000,8000,40),2)
    rng = random.Random(9942)
    for j in range(-12,12):
        join = rng.uniform(-960,960)
        for a,b in ((-3000,join),(join,3000)):
            s.box("woodFloor"+str(rng.randrange(4)),((a+b)*.5,j*142,-766),
                  (b-a-1,141,12),1.65)
    s.box("linen",(0,-474,-333),(548,287,79),26,seg=7)
    s.box("seam",(0,-474,-327),(550,289,4),1.97,seg=3)
    s.box("lacquer",(0,-474,-394),(537,280,83),11,seg=4)
    for sign in (-1,1):
        for side in (-1,1):
            s.box("lacquer",(244*sign,-486+side*119,-596),(41,41,347),4,seg=3)
    s.box("room",(0,1604,238),(8600,10,5200),1)
    # Matte side walls keep the studio background clean beyond the cheeks.
    for x in (-2260,2260):
        s.box("shadow",(x,0,820),(16,4200,3210),1)
    s.box("room",(0,-2010,900),(6400,5,4100),1)
    s.box("shadow",(0,12,2350),(7500,6700,20),1)


def make_case():
    shell = Parts("Cabinet")
    cabinet(shell)
    room(shell)
    iron_frame(shell)
    strings(shell)
    return shell
