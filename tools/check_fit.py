"""Check the two IGES solids at the demo's centre distance.

Requires Node.js and Python packages cadquery-ocp-novtk, manifold3d, numpy and trimesh.
"""

import subprocess
from pathlib import Path
from random import Random

import manifold3d as md
import numpy as np
import trimesh
from OCP.BRep import BRep_Tool
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.IFSelect import IFSelect_RetDone
from OCP.IGESControl import IGESControl_Reader
from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED
from OCP.TopExp import TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS

ROOT = Path(__file__).resolve().parents[1]


def load_iges(name):
    reader = IGESControl_Reader()
    path = ROOT / "gear_models" / name
    if reader.ReadFile(str(path)) != IFSelect_RetDone or reader.TransferRoots() != 1:
        raise ValueError(f"Cannot read {path}")
    shape = reader.OneShape()
    # Use a finer tessellation for measuring interference than for rendering.
    if not BRepMesh_IncrementalMesh(shape, 0.012, False, 0.12, True).IsDone():
        raise ValueError(f"Could not mesh {path}")

    vertices, triangles = [], []
    faces = TopExp_Explorer(shape, TopAbs_FACE)
    while faces.More():
        face = TopoDS.Face_s(faces.Current())
        location = TopLoc_Location()
        mesh = BRep_Tool.Triangulation_s(face, location)
        transform = location.Transformation()
        # Each face uses local, one-based indices and its own winding.
        offset = len(vertices) - 1
        vertices.extend(mesh.Node(i).Transformed(transform).Coord() for i in range(1, mesh.NbNodes() + 1))
        reverse = face.Orientation() == TopAbs_REVERSED
        for i in range(1, mesh.NbTriangles() + 1):
            a, b, c = mesh.Triangle(i).Get()
            if reverse:
                b, c = c, b
            triangles.append((a + offset, b + offset, c + offset))
        faces.Next()

    # Weld coincident face boundaries and remove zero-area triangles at the poles.
    surface = trimesh.Trimesh(np.array(vertices, dtype=np.float32), triangles)
    surface.update_faces(surface.nondegenerate_faces())
    surface.remove_unreferenced_vertices()
    result = md.Manifold(md.Mesh(np.array(surface.vertices, dtype=np.float32),
                                 np.array(surface.faces, dtype=np.uint32)))
    if result.status() != md.Error.NoError or result.is_empty():
        raise ValueError(f"Invalid solid from {name} ({result.status()})")
    return result


def main():
    source = "import { centreDistance } from './js/kinematics.js'; console.log(centreDistance)"
    distance = float(subprocess.check_output(
        ["node", "--input-type=module", "-e", source], cwd=ROOT
    ))
    ball = load_iges("csg_reconstructed.iges")
    pinion = load_iges("mpg_corrected.iges")

    poses = [(phi, twist) for phi in range(181) for twist in (0, 45, 90)]
    rng = Random(1234)
    poses.extend((rng.uniform(-180, 180), rng.uniform(-180, 180)) for _ in range(175))
    worst = 0
    for phi, twist in poses:
        # Counter-rotate the pinion, then express it in the stationary ball frame.
        gear = pinion.rotate((0, 0, -2 * phi)).translate((distance, 0, 0))
        gear = gear.rotate((0, 0, -phi)).rotate((-twist, 0, 0))
        overlap = ball ^ gear
        if overlap.status() != md.Error.NoError:
            raise ValueError(f"Intersection failed at {phi=}, {twist=}")
        worst = max(worst, overlap.volume())
    print(f"Maximum overlap over {len(poses)} relative poses: {worst:.6f} mm³")
    if worst > 1e-6:
        raise SystemExit("Overlap detected between IGES solids.")


if __name__ == "__main__":
    main()
