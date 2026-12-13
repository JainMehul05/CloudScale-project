type Point = readonly [number, number, number];
type Material = readonly [color: number, finish: number, stage: number, lift: number];
type Anchor = { point: Point; lift: number; meter?: boolean };

export const stride = 13;

export const finish = {
  steel: 0,
  substrate: 1,
  signal: 2,
  ground: 3,
  ceramic: 4,
  meter: 5,
  indicator: 6,
} as const;

const up: Point = [0, 1, 0];
const none = -1;
const steel = (color: number, stage = none, lift = 0): Material => [color, finish.steel, stage, lift];
const ceramic = (color: number, stage = none, lift = 0): Material => [color, finish.ceramic, stage, lift];
const light = (color: number, stage: number, lift = 0): Material => [color, finish.indicator, stage, lift];
const etched = (color: number): Material => [color, finish.substrate, none, 0];

class Mesh {
  values: number[] = [];

  vertex(p: Point, n: Point, [color, kind, stage, lift]: Material, u: number, v: number) {
    this.values.push(
      ...p, ...n,
      (color >> 16) & 255, (color >> 8) & 255, color & 255,
      kind + stage * 8 + 8, lift, u, v,
    );
  }

  quad(a: Point, b: Point, c: Point, d: Point, n: Point, material: Material, start = 0, end = 1) {
    this.vertex(a, n, material, start, 0);
    this.vertex(b, n, material, end, 0);
    this.vertex(c, n, material, end, 1);
    this.vertex(a, n, material, start, 0);
    this.vertex(c, n, material, end, 1);
    this.vertex(d, n, material, start, 1);
  }

  cuboid(x: number, y: number, z: number, width: number, height: number, depth: number, mat: Material) {
    const left = x - width / 2, right = x + width / 2;
    const back = z - depth / 2, front = z + depth / 2;
    const a: Point = [left, y, back], b: Point = [right, y, back];
    const c: Point = [right, y, front], d: Point = [left, y, front];
    const A: Point = [left, y + height, back], B: Point = [right, y + height, back];
    const C: Point = [right, y + height, front], D: Point = [left, y + height, front];
    this.quad(A, B, C, D, up, mat);
    this.quad(a, b, B, A, [0, 0, -1], mat);
    this.quad(b, c, C, B, [1, 0, 0], mat);
    this.quad(c, d, D, C, [0, 0, 1], mat);
    this.quad(d, a, A, D, [-1, 0, 0], mat);
  }

  plate(x: number, y: number, z: number, w: number, h: number, d: number, cut: number, mat: Material) {
    const hw = w / 2, hd = d / 2;
    const corners = [
      [-hw + cut, -hd], [hw - cut, -hd], [hw, -hd + cut], [hw, hd - cut],
      [hw - cut, hd], [-hw + cut, hd], [-hw, hd - cut], [-hw, -hd + cut],
    ];
    const bevel = Math.min(h * 0.32, cut * 0.35, 0.08);
    const point = (corner: number[], level: number, inset = 0): Point => [
      x + corner[0] * (1 - inset / hw), level, z + corner[1] * (1 - inset / hd),
    ];
    for (const [i, a] of corners.entries()) {
      const b = corners[(i + 1) % corners.length];
      const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
      const n: Point = [dz / length, 0, -dx / length];
      const A = point(a, y + h - bevel), B = point(b, y + h - bevel);
      const capA = point(a, y + h, bevel), capB = point(b, y + h, bevel);
      this.quad(point(a, y), point(b, y), B, A, n, mat);
      this.quad(A, B, capB, capA, [n[0] * 0.707, 0.707, n[2] * 0.707], mat);
      this.vertex([x, y + h, z], up, mat, 0.5, 0.5);
      this.vertex(capA, up, mat, 0.5 + a[0] / w, 0.5 + a[1] / d);
      this.vertex(capB, up, mat, 0.5 + b[0] / w, 0.5 + b[1] / d);
    }
  }

  trace(points: ReadonlyArray<Point>, width: number, material: Material) {
    let length = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      const dx = b[0] - a[0], dz = b[2] - a[2];
      const distance = Math.hypot(dx, dz);
      if (!distance) continue;
      const x = -dz / distance * width * 0.5;
      const z = dx / distance * width * 0.5;
      this.quad(
        [a[0] + x, a[1], a[2] + z], [b[0] + x, b[1], b[2] + z],
        [b[0] - x, b[1], b[2] - z], [a[0] - x, a[1], a[2] - z],
        up, material, (length % 2) * 0.78, (length % 2) * 0.78 + distance * 0.78,
      );
      length += distance;
    }
  }
}

const cyan = 0x75e5ff;
const amber = 0xffae8b;
const silver = 0xaabfcc;

// Each point is a visible surface on the associated assembly, with its shader lift.
export const infrastructureAnchors: ReadonlyArray<ReadonlyArray<Anchor>> = [
  [{ point: [-4.42, 1.078, -1.26], lift: 1.01 }, { point: [-3.03, 1.082, -0.24], lift: 1.01 }],
  [{ point: [-0.75, 1.807, -0.92], lift: 1.34 }, { point: [-0.49, 1.382, 0.04], lift: 0.96 }],
  [{ point: [2.18, 2.03, -0.79], lift: 0.62 }, { point: [2.012, 1.247, 0.099], lift: 0.62 }],
  [{ point: [4.39, 0.9789, 0.17], lift: 1.31, meter: true }, { point: [3.89, 1.0416, -0.75], lift: 1.64, meter: true }],
  [{ point: [0.78, 0.788, 1.59], lift: 0.54 }, { point: [1.30, 0.788, 1.59], lift: 0.91 }],
  [{ point: [-2.36, 0.766, 1.72], lift: 0.66 }, { point: [-3.60, 0.766, 1.72], lift: 0 }],
];

function source(mesh: Mesh) {
  mesh.plate(-3.72, 0.39, -0.75, 2.36, 0.23, 2.05, 0.25, steel(0x263443));
  for (let i = 0; i < 3; i++) {
    const y = 0.64 + i * 0.16;
    const lift = 0.13 + i * 0.44;
    mesh.plate(-3.72, y, -0.75, 2.03 - i * 0.08, 0.09, 1.58, 0.18, steel(i === 2 ? 0xb0cdd9 : 0x526981, 0, lift));
    if (i < 2) continue;
    const marks = [0.73, 0.48, 1.04, 0.67, 0.91, 0.55];
    marks.forEach((width, j) => {
      mesh.cuboid(-3.9 + width / 2 - 0.27, y + 0.091, -1.24 + j * 0.16, width, 0.019, 0.029, steel(0x204657, 0, lift));
    });
    mesh.cuboid(-4.42, y + 0.092, -1.26, 0.10, 0.026, 0.54, light(cyan, 0, lift));
    mesh.cuboid(-3.03, y + 0.093, -0.24, 0.13, 0.029, 0.13, light(cyan, 0, lift));
  }
  for (let i = 0; i < 6; i++) {
    mesh.cuboid(-4.53 + i * 0.32, 0.49, 0.29, 0.12, 0.027, 0.12, light(cyan, 0));
  }
}

function build(mesh: Mesh) {
  mesh.plate(-0.74, 0.39, -0.92, 3.32, 0.20, 2.63, 0.30, steel(0x2d4459));
  mesh.plate(-0.74, 0.59, -0.92, 3.06, 0.17, 2.44, 0.25, steel(0x577285));
  for (let i = 0; i < 4; i++) {
    const y = 0.8 + i * 0.226;
    const lift = i * 0.38 + 0.20;
    const cap = i === 3;
    mesh.plate(-0.74, y, -0.92, 2.80 - 0.09 * i, cap ? 0.23 : 0.128, 2.26 - 0.12 * i, 0.23, steel(cap ? 0x9eb6c6 : 0x51687a, 1, lift));
    if (!cap) {
      for (let j = 0; j < 9; j++) {
        mesh.cuboid(-1.72 + j * 0.246, y + 0.104, 0.16 - i * 0.06, 0.09, 0.026, 0.14, light(cyan, 1, lift));
        mesh.cuboid(0.65 - i * 0.05, y + 0.104, -1.89 + j * 0.241, 0.10, 0.026, 0.08, light(cyan, 1, lift));
      }
      continue;
    }
    mesh.plate(-0.74, y + 0.232, -0.92, 1.95, 0.032, 1.54, 0.12, ceramic(0x264556, 1, lift));
    mesh.plate(-0.74, y + 0.265, -0.92, 1.51, 0.042, 1.16, 0.14, ceramic(0x65848f, 1, lift));
    for (let j = 0; j < 5; j++) {
      mesh.cuboid(-1.25 + j * 0.25, y + 0.307, -0.92, 0.071, 0.022, 0.65, light(cyan, 1, lift));
    }
  }
}

function runtime(mesh: Mesh) {
  mesh.plate(2.18, 0.4, -0.79, 2.62, 0.18, 2.45, 0.25, steel(0x283d4e));
  for (let i = 0; i < 3; i++) {
    const x = 1.40 + i * 0.78;
    const y = 0.59;
    const height = 1.02 + (1 - Math.abs(i - 1)) * 0.27;
    const lift = (i + 1) * 0.31;
    mesh.plate(x, y, -0.79, 0.62, height, 1.65, 0.12, steel(0x708895, 2, lift));
    mesh.plate(x, y + height, -0.79, 0.57, 0.15, 1.47, 0.10, ceramic(0x95adbe, 2, lift));
    for (let j = 0; j < 4; j++) {
      mesh.cuboid(x, y + 0.16 + j * 0.22, 0.035, 0.50, 0.095, 0.07, steel(0x173342, 2, lift));
      mesh.cuboid(x - 0.168, y + 0.17 + j * 0.22, 0.077, 0.070, 0.047, 0.04, light(cyan, 2, lift));
      mesh.cuboid(x + 0.032, y + 0.17 + j * 0.22, 0.077, 0.19, 0.025, 0.045, steel(0x88a2ac, 2, lift));
    }
  }
}

function telemetry(mesh: Mesh) {
  mesh.plate(4.27, 0.41, -0.54, 1.36, 0.15, 2.26, 0.15, steel(0x456375));
  mesh.plate(4.27, 0.56, -0.54, 1.21, 0.13, 2.08, 0.09, ceramic(0x183743));
  for (let i = 0; i < 4; i++) {
    const row = -1.21 + i * 0.46;
    mesh.cuboid(4.27, 0.69, row, 1.01, 0.038, 0.30, steel(0x365569));
    for (let j = 0; j < 7; j++) {
      const phase = 0.32 + ((j * 17 + i * 31) % 19) * 0.11;
      mesh.cuboid(3.89 + j * 0.125, 0.73, row, 0.081, phase * 0.19, 0.15,
        [0x7bcfe5, finish.meter, 3, phase]);
    }
  }
}

function evidence(mesh: Mesh) {
  mesh.plate(0.8, 0.4, 1.63, 2.06, 0.15, 1.26, 0.15, steel(0x506a7b));
  mesh.plate(0.8, 0.55, 1.63, 1.86, 0.12, 1.07, 0.12, ceramic(0x183641));
  for (let i = 0; i < 3; i++) {
    const lift = 0.17 + i * 0.37;
    mesh.plate(0.26 + 0.52 * i, 0.682, 1.63, 0.43, 0.08, 0.70, 0.08, ceramic(i === 1 ? 0x8f514d : 0x4b7c89, 4, lift));
    mesh.cuboid(0.26 + 0.52 * i, 0.763, 1.59, 0.125, 0.025, 0.36, light(i === 1 ? amber : cyan, 4, lift));
  }
}

function recovery(mesh: Mesh) {
  for (let i = 0; i < 2; i++) {
    const x = -3.60 + i * 1.24;
    const accent = i ? cyan : amber;
    mesh.plate(x, 0.41, 1.72, 0.98, 0.2, 0.96, 0.14, steel(0x566f7a));
    mesh.plate(x, 0.61, 1.72, 0.88, 0.12, 0.84, 0.10, ceramic(i ? 0x2e656d : 0x69565a, 5, i * 0.66));
    mesh.cuboid(x, 0.731, 1.72, 0.51, 0.035, 0.082, light(accent, 5, i * 0.66));
  }
}

function machineDetails(mesh: Mesh) {
  const seam = steel(0x233235);
  const edge = steel(0x778b88);
  // Cutouts, stiffeners, and guide ribs stay on the existing six-module chassis.
  for (let i = 0; i < 12; i++) {
    const x = -4.86 + i * 0.88;
    mesh.cuboid(x, 0.105, 2.997, 0.38, 0.047, 0.019, seam);
  }
  for (const x of [-4.82, 4.82]) {
    mesh.plate(x, 0.408, 1.95, 0.67, 0.045, 0.34, 0.06, edge);
    mesh.cuboid(x, 0.454, 1.95, 0.48, 0.013, 0.06, seam);
  }
  for (let i = 0; i < 10; i++) {
    const x = -1.79 + i * 0.223;
    mesh.cuboid(x, 0.594, 0.32, 0.084, 0.075, 0.09, seam);
  }
  for (let i = 0; i < 3; i++) {
    const y = 0.931 + i * 0.226;
    const lift = 0.20 + i * 0.38;
    for (let j = 0; j < 4; j++) {
      const z = -1.48 + j * 0.23;
      mesh.trace([[-1.73, y, z], [-1.31, y, z], [-1.04, y, z + 0.17], [0.19, y, z + 0.17]],
        0.019, steel(0x455550, 1, lift));
    }
  }
  for (let i = 0; i < 6; i++) {
    const z = -1.36 + i * 0.24;
    mesh.cuboid(2.63, 0.586, z, 0.05, 0.16, 0.09, steel(0x607276, 2, 0.93));
  }
  for (let i = 0; i < 8; i++) {
    const z = -1.46 + i * 0.22;
    mesh.cuboid(-4.835, 0.534, z, 0.033, 0.073, 0.08, edge);
  }
}

function routing(mesh: Mesh) {
  const line = (color: number, stage: number, points: ReadonlyArray<Point>, width = 0.085) =>
    mesh.trace(points, width, [color, finish.signal, stage, 0]);
  line(cyan, 0, [[-5.45, 0.407, 1.17], [-4.37, 0.407, 1.17], [-4, 0.407, 0.8], [-4, 0.407, 0.13]]);
  line(cyan, 1, [[-3.60, 0.407, 0.28], [-3.60, 0.407, 0.66], [-1.76, 0.407, 0.66], [-1.36, 0.407, 0.29]]);
  line(cyan, 2, [[-0.25, 0.407, 0.30], [0.15, 0.407, 0.69], [1.54, 0.407, 0.69], [1.98, 0.407, 0.30]]);
  line(cyan, 3, [[2.47, 0.407, 0.37], [2.80, 0.407, 0.73], [4.3, 0.407, 0.73], [4.35, 0.407, 0.52]]);
  line(amber, 4, [[4.33, 0.409, 0.51], [4.33, 0.409, 1.18], [3.87, 0.409, 1.62], [1.75, 0.409, 1.62]]);
  line(cyan, 5, [[0.80, 0.407, 2.24], [0.45, 0.407, 2.61], [-3.25, 0.407, 2.61], [-3.60, 0.407, 2.25]]);
  line(cyan, 5, [[-2.35, 0.407, 2.17], [-1.93, 0.407, 2.59], [2.57, 0.407, 2.59], [3.32, 0.407, 1.83], [3.32, 0.407, 0.97], [2.9, 0.407, 0.54]]);
  for (const z of [-2.66, 2.78]) {
    line(0x66889a, none, [[-5.20, 0.405, z], [-1.12, 0.405, z]], 0.045);
    line(0x66889a, none, [[1.44, 0.405, z], [5.24, 0.405, z]], 0.045);
  }
}

export function infrastructureGeometry(living = false) {
  const ground = new Mesh(), chassis = new Mesh(), traces = new Mesh();
  ground.quad([-24, -0.08, -24], [24, -0.08, -24], [24, -0.08, 24], [-24, -0.08, 24], up, [0, finish.ground, none, 0]);

  chassis.plate(0, 0, 0, 11.75, 0.20, 6.02, 0.65, steel(0x172630));
  chassis.plate(0, 0.20, 0, 11.91, 0.10, 6.18, 0.66, steel(0x7e9aa4));
  chassis.plate(0, 0.30, 0, 11.64, 0.10, 6.0, 0.63, etched(0x293c49));

  for (const x of [-5.16, 5.16]) {
    for (const z of [-2.43, 2.43]) {
      chassis.plate(x, 0.4, z, 0.235, 0.06, 0.235, 0.070, steel(0x9db2b7));
      chassis.cuboid(x, 0.462, z, 0.13, 0.014, 0.033, steel(0x364753));
    }
  }
  for (let i = 0; i < 25; i++) {
    const x = -4.2 + i * 0.31;
    const major = i % 5 === 0;
    chassis.cuboid(x, 0.398, 2.87, major ? 0.018 : 0.009, 0.010, major ? 0.13 : 0.067, steel(major ? silver : 0x547080));
  }
  for (let i = 0; i < 11; i++) {
    chassis.cuboid(-5.53, 0.397, -1.51 + i * 0.28, i % 5 === 0 ? 0.13 : 0.075, 0.012, 0.015, steel(0x96aab5));
  }
  source(chassis);
  build(chassis);
  runtime(chassis);
  telemetry(chassis);
  evidence(chassis);
  recovery(chassis);
  if (living) machineDetails(chassis);
  routing(traces);
  return [ground, chassis, traces].map(mesh => new Float32Array(mesh.values));
}
