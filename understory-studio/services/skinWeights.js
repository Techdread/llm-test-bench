// Runs the vendored Mesh2Motion solver over one fitted skeleton and a set of
// meshes. Imported by skinningWorker.js, so every import here must resolve
// WITHOUT an import map — module Workers do not inherit the document's.
import { Bone, BufferGeometry, Float32BufferAttribute, Vector3 } from '../../shared/lib/three/0.185.1/build/three.module.js';
import SkinningAlgorithm from '../../shared/lib/mesh2motion/1.0.0/solvers/SkinningAlgorithm.js';
import { HeadWeightCorrector } from '../../shared/lib/mesh2motion/1.0.0/solvers/HeadWeightCorrector.js';

/** Distance from a point to the segment a–b (all [x, y, z]). */
function segmentDistance(p, a, b) {
  const ab = b.map((n, i) => n - a[i]);
  const length = ab.reduce((sum, n) => sum + n * n, 0);
  const t = length ? Math.max(0, Math.min(1, ab.reduce((sum, n, i) => sum + n * (p[i] - a[i]), 0) / length)) : 0;
  return Math.hypot(...p.map((n, i) => n - (a[i] + ab[i] * t)));
}

/**
 * Mesh2Motion's head correction hands every arm-weighted vertex above a height
 * line to the head bone. That is meant for hair hanging beside the arms, but
 * our characters are in a T-pose: the line sits at the base of the neck, the
 * arms run level at shoulder height, and the top of each arm, sleeve and hand
 * pokes above it. Those vertices then followed the head instead of the arm, so
 * when the arms came down they stayed behind as stretched "wings" reaching to
 * the T-pose wrists.
 *
 * So a vertex above the line is only offered to the corrector when it is
 * between the shoulders (where hair hangs) or nearer the head (a line straight
 * up from the head joint) than any arm bone (shoulder → elbow → wrist → hand
 * tip). That keeps a head wider than the shoulders on the head. Returns how
 * many vertices were moved to the head.
 */
export function applyHeadCorrection(positions, bones, planeHeight, skinIndices, skinWeights) {
  const at = name => bones.find(bone => bone.name === name)?.getWorldPosition(new Vector3()).toArray();
  const neck = at('neck_01'), head = at('head');
  const arms = ['l', 'r'].map(side => ['upperarm', 'lowerarm', 'hand', 'hand_leaf'].map(bone => at(`${bone}_${side}`)).filter(Boolean));
  const centre = neck?.[0] ?? 0;
  const reach = Math.min(...arms.map(chain => chain[0]).filter(Boolean).map(shoulder => Math.abs(shoulder[0] - centre)));

  const masked = Float32Array.from(positions);
  for (let i = 0; i < masked.length; i += 3) {
    const point = [masked[i], masked[i + 1], masked[i + 2]];
    if (point[1] <= planeHeight || !Number.isFinite(reach) || !head) continue;
    if (Math.abs(point[0] - centre) < reach) continue;
    const toHead = point[1] <= head[1] ? Math.hypot(...point.map((n, k) => n - head[k])) : Math.hypot(point[0] - head[0], point[2] - head[2]);
    const toArm = Math.min(...arms.flatMap(chain => chain.slice(1).map((joint, k) => segmentDistance(point, chain[k], joint))));
    // An arm vertex is dropped below the line, so the corrector skips it.
    if (toArm <= toHead) masked[i + 1] = -Infinity;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(masked, 3));
  try {
    return new HeadWeightCorrector(geometry, bones, planeHeight)
      .apply_head_weight_correction(skinIndices, skinWeights) ?? 0;
  } finally {
    geometry.dispose();
  }
}

export function calculateSkinWeights(data) {
  const bones = data.bones.map(spec => {
    const bone = new Bone();
    bone.name = spec.name;
    bone.position.fromArray(spec.position);
    bone.quaternion.fromArray(spec.quaternion);
    bone.scale.fromArray(spec.scale);
    return bone;
  });
  data.bones.forEach((spec, i) => { if (spec.parent >= 0) bones[spec.parent].add(bones[i]); });

  const root = bones[0];
  root.updateMatrixWorld(true);
  const solver = new SkinningAlgorithm(root, 'human');

  // The head corrector needs to know where the head stops being the torso. It
  // is run here, limited to the area between the shoulders, rather than inside
  // the solver (see applyHeadCorrection).
  const neck = bones.find(bone => bone.name === 'neck_01');
  const planeHeight = neck.getWorldPosition(new Vector3()).y;
  solver.set_head_weight_correction_enabled(false);

  return data.meshes.map(mesh => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(mesh.positions, 3));
    if (mesh.index) geometry.setIndex(Array.from(mesh.index));
    try {
      solver.set_geometry(geometry);
      const [indices, weights] = solver.calculate_indexes_and_weights();
      applyHeadCorrection(mesh.positions, solver.bones_master_data, planeHeight, indices, weights);
      return { indices: new Uint16Array(indices), weights: new Float32Array(weights) };
    } finally {
      geometry.dispose();
    }
  });
}
