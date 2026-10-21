"""두산 공식 M0609 메시(DAE, mm 단위)를 화면용 GLB 하나로 묶는다.

원본: https://github.com/DoosanRobotics/doosan-robot2 (commit 6c5f3ba, dsr_description2/meshes/m0609_white)
링크마다 노드 이름을 link_0 ~ link_6 으로 붙이고(부품이 여럿이면 link_2_1 처럼), 좌표는 링크 좌표계 그대로(m) 둔다.
경로 계산의 충돌 근사로 쓰도록, 링크마다 표면 점을 격자(GRID)로 묶어 표면을 덮는 구 목록도 만든다(lib/m0609_spheres.json).

usage: python -I scripts/convert_m0609_mesh.py <m0609_white 폴더> public/models/m0609/m0609.glb lib/m0609_spheres.json
필요: trimesh, numpy (pip install trimesh numpy)
"""
import json
import sys
import numpy as np
import trimesh

GRID = 0.06   # m. 작을수록 구가 많고 정확함

PARTS = {0: ['0_0'], 1: ['1_0'], 2: ['2_0', '2_1', '2_2'], 3: ['3_0'], 4: ['4_0', '4_1'], 5: ['5_0'], 6: ['6_0']}


def cover_spheres(points):
    """표면 점을 격자 칸으로 묶고, 칸마다 점들의 중심과 그 칸의 점을 모두 덮는 반지름을 구한다."""
    keys = np.floor(points / GRID).astype(int)
    out = []
    for key in np.unique(keys, axis=0):
        pts = points[(keys == key).all(axis=1)]
        c = pts.mean(axis=0)
        out.append([round(float(v), 4) for v in c] + [round(float(np.linalg.norm(pts - c, axis=1).max()) + 0.005, 4)])
    return out


def main(src, out, spheres_out):
    np.random.seed(0)   # 표면 점 뽑기를 매번 같게
    scene = trimesh.Scene()
    spheres = []
    for link, parts in PARTS.items():
        bounds, points = [], []
        for k, part in enumerate(parts):
            loaded = trimesh.load(f'{src}/MF0609_{part}.dae', force='scene')
            for j, geom in enumerate(loaded.dump()):   # 원본 좌표계 그대로 펼친 메시들
                geom.apply_scale(0.001)                 # 원본 정점은 mm (URDF 도 scale 0.001 을 씀)
                name = f'link_{link}' if len(parts) == 1 and j == 0 else f'link_{link}_{k}_{j}'
                scene.add_geometry(geom, node_name=name, geom_name=name)
                bounds.append(geom.bounds)
                points.append(geom.sample(4000, return_index=False) if geom.area > 0 else geom.vertices)
                points.append(geom.vertices)
        lo = [min(b[0][i] for b in bounds) for i in range(3)]
        hi = [max(b[1][i] for b in bounds) for i in range(3)]
        sph = cover_spheres(np.vstack(points))
        spheres.append(sph)
        print(f'link_{link}: min {[round(float(v), 3) for v in lo]} max {[round(float(v), 3) for v in hi]}, spheres {len(sph)}')
    scene.export(out)
    with open(spheres_out, 'w') as f:
        json.dump({'grid_m': GRID, 'source': 'DoosanRobotics/doosan-robot2@6c5f3ba m0609_white', 'links': spheres}, f)
    print('wrote', out, spheres_out)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3])
