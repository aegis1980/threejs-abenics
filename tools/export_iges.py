"""Export the simulation's corrected pinion as one millimetre-scale IGES solid."""

import math
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from OCP.BRepAlgoAPI import BRepAlgoAPI_Check
from OCP.BRepBuilderAPI import (
    BRepBuilderAPI_MakeEdge, BRepBuilderAPI_MakeFace, BRepBuilderAPI_MakeSolid,
    BRepBuilderAPI_MakeWire, BRepBuilderAPI_Sewing,
)
from OCP.BRepCheck import BRepCheck_Analyzer
from OCP.BRepLib import BRepLib
from OCP.Geom import Geom_BSplineSurface
from OCP.gp import gp_Ax2, gp_Ax3, gp_Circ, gp_Cylinder, gp_Dir, gp_Pln, gp_Pnt
from OCP.IFSelect import IFSelect_RetDone
from OCP.IGESControl import IGESControl_Reader, IGESControl_Writer
from OCP.TColgp import TColgp_Array2OfPnt
from OCP.TCollection import TCollection_HAsciiString
from OCP.TColStd import TColStd_Array1OfInteger, TColStd_Array1OfReal
from OCP.TopAbs import TopAbs_SOLID
from OCP.TopoDS import TopoDS

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "gear_models" / "mpg_corrected.iges"
TEETH = 16


def pinion_grid():
    source = """
        import { generateMonopole } from './js/monopole.js'
        const { positions } = generateMonopole()
        process.stdout.write(Buffer.from(new Float64Array(positions).buffer))
    """
    raw = subprocess.check_output(["node", "--input-type=module", "-e", source], cwd=ROOT)
    xyz = np.frombuffer(raw, dtype=np.float64).reshape(-1, 3)
    # Each angular column crosses z=0 once and ends at the two bore rims.
    columns = np.count_nonzero(xyz[:, 2] == 0)
    if not columns or columns % TEETH:
        raise ValueError("Expected a whole number of columns per tooth")
    grid = xyz.reshape(columns, -1, 3)
    return grid[:, 1:-1], np.linalg.norm(grid[0, 0, :2])


def clamp(p):
    # Convert the ends of a uniform cubic B-spline to clamped control points.
    # Adjacent patches share two derivatives at the join, including the seam.
    q = p.copy()
    q[0] = (p[0] + 4 * p[1] + p[2]) / 6
    q[1] = (2 * p[1] + p[2]) / 3
    q[-2] = (2 * p[-2] + p[-3]) / 3
    q[-1] = (p[-3] + 4 * p[-2] + p[-1]) / 6
    return q


def knots(spans):
    values = TColStd_Array1OfReal(1, spans + 1)
    multiplicities = TColStd_Array1OfInteger(1, spans + 1)
    for i in range(spans + 1):
        values.SetValue(i + 1, i)
        multiplicities.SetValue(i + 1, 4 if i in (0, spans) else 1)
    return values, multiplicities


def tooth_surface(samples):
    # Use the sampled positions as a smoothing control net. Extrapolate
    # one row past each end so the surface reaches both flat end faces.
    net = np.pad(clamp(samples), ((0, 0), (1, 1), (0, 0)), mode="reflect", reflect_type="odd")
    net = clamp(net.swapaxes(0, 1)).swapaxes(0, 1)
    nu, nv, _ = net.shape
    poles = TColgp_Array2OfPnt(1, nu, 1, nv)
    for i in range(nu):
        for j in range(nv):
            poles.SetValue(i + 1, j + 1, gp_Pnt(*net[i, j]))
    u, mu = knots(nu - 3)
    v, mv = knots(nv - 3)
    return Geom_BSplineSurface(poles, u, v, mu, mv, 3, 3)


def make_pinion(grid, radius):
    pitch = len(grid) // TEETH
    ends = [BRepBuilderAPI_MakeWire(), BRepBuilderAPI_MakeWire()]
    sewing = BRepBuilderAPI_Sewing(1e-6)
    for start in range(0, len(grid), pitch):
        columns = np.arange(start - 1, start + pitch + 2) % len(grid)
        surface = tooth_surface(grid[columns])
        sewing.Add(BRepBuilderAPI_MakeFace(surface, 1e-7).Face())
        for wire, v in zip(ends, (0, grid.shape[1] - 1)):
            wire.Add(BRepBuilderAPI_MakeEdge(surface.VIso(v)).Edge())

    bottom, top = grid[0, [0, -1], 2]
    for z, outer in zip((bottom, top), ends):
        axis = gp_Ax2(gp_Pnt(0, 0, z), gp_Dir(0, 0, 1))
        edge = BRepBuilderAPI_MakeEdge(gp_Circ(axis, radius)).Edge()
        hole = BRepBuilderAPI_MakeWire(edge).Wire()
        hole.Reverse()
        cap = BRepBuilderAPI_MakeFace(gp_Pln(gp_Ax3(axis)), outer.Wire(), True)
        cap.Add(hole)
        face = cap.Face()
        if z == bottom:
            face.Reverse()
        sewing.Add(face)

    bore = BRepBuilderAPI_MakeFace(gp_Cylinder(gp_Ax3(), radius), 0, math.tau, bottom, top).Face()
    bore.Reverse()
    sewing.Add(bore)
    sewing.Perform()
    if sewing.NbFreeEdges() or sewing.NbMultipleEdges():
        raise ValueError("The pinion surfaces did not form a closed shell")
    solid = BRepBuilderAPI_MakeSolid(TopoDS.Shell_s(sewing.SewedShape())).Solid()
    if not BRepLib.OrientClosedSolid_s(solid) or not BRepCheck_Analyzer(solid).IsValid():
        raise ValueError("Invalid pinion solid")
    return solid


def export(solid, path, description):
    writer = IGESControl_Writer("MM", 1)  # IGES type 186, manifold solid B-rep
    writer.Model().AddStartLine(description)
    header = writer.Model().ChangeGlobalSection()
    header.SetFileName(TCollection_HAsciiString(path.name))
    header.SetAuthorName(TCollection_HAsciiString("threejs-abenics"))
    if not writer.AddShape(solid) or not writer.Write(str(path)):
        raise OSError("IGES export failed")

    reader = IGESControl_Reader()
    if reader.ReadFile(str(path)) != IFSelect_RetDone or reader.TransferRoots() != 1:
        raise ValueError("IGES round trip failed")
    result = reader.OneShape()
    if result.ShapeType() != TopAbs_SOLID or not BRepCheck_Analyzer(result).IsValid():
        raise ValueError("Expected one valid solid after import")
    if not BRepAlgoAPI_Check(result, True, True).IsValid():
        raise ValueError("Imported solid failed the small-edge or self-intersection check")


if __name__ == "__main__":
    pinion = make_pinion(*pinion_grid())
    with tempfile.TemporaryDirectory(dir=OUTPUT.parent) as folder:
        temp = Path(folder) / OUTPUT.name
        export(pinion, temp, "ABENICS corrected monopole gear. Axle along Z, pole towards -X.")
        temp.replace(OUTPUT)
    print(f"Verified and saved {OUTPUT}")
