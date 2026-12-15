"""Rebuild the full-size cross spherical gear from its recovered tooth profile."""

from math import acos, cos, pi, sin, tan
from pathlib import Path
import tempfile

import numpy as np
from OCP.BRepAlgoAPI import BRepAlgoAPI_Common
from OCP.BRepBuilderAPI import (
    BRepBuilderAPI_MakeEdge, BRepBuilderAPI_MakeFace,
    BRepBuilderAPI_MakeWire, BRepBuilderAPI_Transform,
)
from OCP.BRepCheck import BRepCheck_Analyzer
from OCP.BRepPrimAPI import BRepPrimAPI_MakeRevol
from OCP.GC import GC_MakeArcOfCircle
from OCP.GeomAbs import GeomAbs_C2
from OCP.GeomAPI import GeomAPI_PointsToBSpline
from OCP.gp import gp_Ax1, gp_Dir, gp_Pnt, gp_Trsf
from OCP.TColgp import TColgp_Array1OfPnt
from OCP.TopAbs import TopAbs_SOLID
from OCP.TopExp import TopExp_Explorer
from OCP.TopTools import TopTools_ListOfShape

from export_iges import ROOT, export

OUTPUT = ROOT / "gear_models" / "csg_reconstructed.iges"

# Measurements from the full-resolution cross spherical gear (cdd2fce).
TEETH = 32
PITCH_RADIUS = 48.0
ROOT_RADIUS = 44.3492
TIP_RADIUS = 51.0
PRESSURE_ANGLE = pi / 9
PITCH = 2 * pi / TEETH
BASE_RADIUS = PITCH_RADIUS * cos(PRESSURE_ANGLE)
BASE_ANGLE = PITCH / 4 + tan(PRESSURE_ANGLE) - PRESSURE_ANGLE
TIP_PRESSURE = acos(BASE_RADIUS / TIP_RADIUS)
TIP_ANGLE = BASE_ANGLE - tan(TIP_PRESSURE) + TIP_PRESSURE


def point(radius, angle):
    return gp_Pnt(radius * cos(angle), radius * sin(angle), 0)


def arc(radius, start, end):
    curve = GC_MakeArcOfCircle(
        point(radius, start), point(radius, (start + end) / 2), point(radius, end)
    ).Value()
    return BRepBuilderAPI_MakeEdge(curve).Edge()


def flank(centre, sign):
    # The involute starts at the base circle. Extend it radially to the root.
    t = np.linspace(0, tan(TIP_PRESSURE), 29)
    radii = np.r_[np.linspace(ROOT_RADIUS, BASE_RADIUS, 7)[:-1], BASE_RADIUS * np.hypot(1, t)]
    angles = np.r_[np.full(6, BASE_ANGLE), BASE_ANGLE - t + np.arctan(t)]
    points = TColgp_Array1OfPnt(1, len(radii))
    for i, (radius, offset) in enumerate(zip(radii, angles), 1):
        points.SetValue(i, point(radius, centre + sign * offset))
    curve = GeomAPI_PointsToBSpline(points, 3, 8, GeomAbs_C2, 0.00015).Curve()
    edge = BRepBuilderAPI_MakeEdge(curve).Edge()
    if sign > 0:
        edge.Reverse()
    return edge


def single_axis_gear():
    # Sweep a half-section about its diameter, with a tooth at each pole.
    profile = BRepBuilderAPI_MakeWire()
    for i in range(TEETH // 2 + 1):
        centre = PITCH * i
        if i:
            profile.Add(flank(centre, -1))
        profile.Add(arc(TIP_RADIUS, max(0, centre - TIP_ANGLE), min(pi, centre + TIP_ANGLE)))
        if i < TEETH // 2:
            profile.Add(flank(centre, 1))
            profile.Add(arc(ROOT_RADIUS, centre + BASE_ANGLE, centre + PITCH - BASE_ANGLE))
    profile.Add(BRepBuilderAPI_MakeEdge(point(TIP_RADIUS, pi), point(TIP_RADIUS, 0)).Edge())
    half = BRepBuilderAPI_MakeFace(profile.Wire()).Face()
    return BRepPrimAPI_MakeRevol(half, gp_Ax1(gp_Pnt(), gp_Dir(1, 0, 0))).Shape()


def rotate(shape, axis, angle):
    transform = gp_Trsf()
    transform.SetRotation(gp_Ax1(gp_Pnt(), gp_Dir(*axis)), angle)
    return BRepBuilderAPI_Transform(shape, transform, True).Shape()


def make_csg():
    gear = single_axis_gear()
    # Spin each rotationally symmetric body about its own axis to place the
    # surface seams away from the symmetry planes before intersecting them.
    a = rotate(gear, (1, 0, 0), 0.535)
    b = rotate(rotate(gear, (0, 0, 1), pi / 2), (0, 1, 0), 1.31)
    arguments = TopTools_ListOfShape()
    arguments.Append(a)
    tools = TopTools_ListOfShape()
    tools.Append(b)
    common = BRepAlgoAPI_Common()
    common.SetArguments(arguments)
    common.SetTools(tools)
    common.SetRunParallel(True)
    common.SetFuzzyValue(1e-5)
    common.Build()
    if not common.IsDone():
        raise ValueError("Could not intersect the two gear patterns")
    solids = TopExp_Explorer(common.Shape(), TopAbs_SOLID)
    if not solids.More():
        raise ValueError("The intersection produced no solid")
    solid = solids.Current()
    solids.Next()
    if solids.More() or not BRepCheck_Analyzer(solid).IsValid():
        raise ValueError("Expected a single valid cross spherical gear")
    return solid


if __name__ == "__main__":
    ball = make_csg()
    with tempfile.TemporaryDirectory(dir=OUTPUT.parent) as folder:
        temp = Path(folder) / OUTPUT.name
        export(ball, temp, "ABENICS cross spherical gear. Tooth axes X and Y. Units mm.")
        temp.replace(OUTPUT)
    print(f"Verified and saved {OUTPUT}")
