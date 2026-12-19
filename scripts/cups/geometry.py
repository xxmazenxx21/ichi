"""The two ichi cups' real-world sizes, shared by print.py (the artwork) and build.py (Blender).

Centimetres. z = 0 is the table, the logo faces -Y (angle 0), angles grow towards the viewer's right.

The sizes are the standard 12 oz ones the brief gives ("about" 11 and 10.5 cm tall). Solved from the
reference photos (brand/refs/cups) the photographed cups are taller: 12.0 cm hot, 12.7 cm iced, at the
same diameters. So both heights sit at the top of "about". To match the photos outright, change
HOT_H and ICED_H here, then run print.py and build.py again.
"""
from math import atan2, cos, hypot, pi, sin

# --- hot: 12 oz double-wall paper cup -------------------------------------------------
HOT_H = 11.5  # to the crown of the rolled rim
HOT_R_RIM = 4.5  # 9 cm across the rim
HOT_R_BASE = 3.0  # 6 cm across the base
HOT_LIP = 0.42  # height of the rolled rim

# the printed sleeve: a truncated cone from the white band up to the rim
WRAP_Z0, WRAP_R0 = 1.15, 3.24
WRAP_Z1, WRAP_R1 = HOT_H - HOT_LIP + 0.06, 4.2

# --- iced: 12 oz clear PET cup --------------------------------------------------------
ICED_H = 11.0  # to the lip, without the lid
ICED_R_LIP = 4.9  # 9.8 cm across the lip
ICED_R_BASE = 3.0  # 6 cm across the base
# the plain wall that carries the print, between the stacking ledge and the lower rib
WALL_Z0, WALL_R0 = 1.5, 3.3
WALL_Z1, WALL_R1 = ICED_H - 2.25, 4.05


class Cone:
    """A truncated cone and its flat pattern: an annular sector around the cone's apex."""

    def __init__(self, z0, r0, z1, r1, seam=-90.0):
        self.z0, self.r0, self.z1, self.r1, self.seam = z0, r0, z1, r1, seam
        self.slant = hypot(z1 - z0, r1 - r0)
        self.k = (r1 - r0) / self.slant  # sin of the half angle = flat degrees per cup degree
        self.R0, self.R1 = r0 / self.k, r1 / self.k  # flat radii of the bottom and top arcs
        self.sweep = 360 * self.k

    def flat(self, angle, t):
        """Cup angle (degrees) and height along the wall (0..1) -> flat pattern, y up, apex at 0,0.
        The pattern is symmetric: its middle is half a turn from the seam."""
        a = (angle - self.seam - 180) * self.k * pi / 180
        R = self.R0 + (self.R1 - self.R0) * t
        return R * sin(a), R * cos(a)

    def wrap(self, x, y, off=0.0):
        """Flat pattern -> the point on the cup, pushed `off` cm out along the normal."""
        R, a = hypot(x, y), atan2(x, y)
        angle = (a / self.k) + (self.seam + 180) * pi / 180
        t = (R - self.R0) / (self.R1 - self.R0)
        nr, nz = (self.z1 - self.z0) / self.slant, -(self.r1 - self.r0) / self.slant
        r = self.r0 + (self.r1 - self.r0) * t + off * nr
        z = self.z0 + (self.z1 - self.z0) * t + off * nz
        return r * sin(angle), -r * cos(angle), z


HOT = Cone(WRAP_Z0, WRAP_R0, WRAP_Z1, WRAP_R1)
ICED = Cone(WALL_Z0, WALL_R0, WALL_Z1, WALL_R1, seam=-180.0)

# the hot cup's artboard (cm): 2:1, the sector plus its bleed
ART_W, ART_H = 27.2, 13.6
BLEED = 0.4


def _art_origin():
    """The apex's place on the artboard (y down), with the sector centred."""
    a = HOT.sweep / 2 * pi / 180
    top, bottom = HOT.R1, HOT.R0 * cos(a)
    return ART_W / 2, ART_H / 2 + (top + bottom) / 2


ART_X, ART_Y = _art_origin()


def hot_uv(angle, t):
    """Where a point of the sleeve sits on the artboard, 0..1, v up."""
    x, y = HOT.flat(angle, t)
    return (x + ART_X) / ART_W, 1 - (ART_Y - y) / ART_H
