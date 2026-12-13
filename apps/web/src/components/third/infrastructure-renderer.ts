import { infrastructureAnchors, infrastructureGeometry, stride } from "./infrastructure-geometry";
import { fragmentSource, vertexSource } from "./infrastructure-shaders";

const lens = 1 / Math.tan((38 * Math.PI) / 360);
const azimuths = [-0.53, -0.46, -0.36, -0.28, -0.38, -0.49];
const elevations = [0.58, 0.56, 0.58, 0.70, 0.66, 0.65];
const distanceOffsets = [0, 0.32, -0.15, 0.12, -0.17, 0.19];

type Mesh = { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number };
type Vector = [number, number, number];
type Frame = { stages: Float32Array; pointerX: number; pointerY: number; time: number; aspect: number };
type Camera = {
  yaw: number;
  pitch: number;
  distance: number;
  focalLength: number;
  target: Vector;
};
type Design = { look?: "relay" | "living" };

const livingCamera: readonly Camera[] = [
  { yaw: -0.57, pitch: 0.55, distance: 12.5, focalLength: 2.82, target: [-0.58, 0.43, 0] },
  { yaw: -0.43, pitch: 0.43, distance: 10.7, focalLength: 2.90, target: [-0.92, 0.88, -0.28] },
  { yaw: -0.16, pitch: 0.49, distance: 10.9, focalLength: 2.86, target: [1.08, 0.73, -0.20] },
  { yaw: 0.10, pitch: 0.73, distance: 11.4, focalLength: 2.80, target: [1.39, 0.57, 0.02] },
  { yaw: -0.26, pitch: 0.66, distance: 10.5, focalLength: 2.94, target: [0.36, 0.55, 0.62] },
  { yaw: -0.61, pitch: 0.60, distance: 12.8, focalLength: 2.78, target: [-0.32, 0.40, 0.18] },
];

export function writeStageWeights(progress: number, weights: Float32Array) {
  const position = Number.isFinite(progress) ? Math.min(5, Math.max(0, progress)) : 0;
  const stage = Math.floor(position);
  const fraction = position - stage;
  const blend = fraction * fraction * (3 - 2 * fraction);
  weights.fill(0);
  weights[stage] = 1 - blend;
  if (stage < 5) weights[stage + 1] = blend;
}

export function framebufferSize(width: number, height: number, dpr: number, low: boolean) {
  const pixelLimit = low ? 520_000 : 1_120_000;
  const ratio = Math.min(dpr, low ? 1 : 1.45, Math.sqrt(pixelLimit / Math.max(1, width * height)));
  return { width: Math.max(1, Math.floor(width * ratio)), height: Math.max(1, Math.floor(height * ratio)) };
}

function compile(gl: WebGL2RenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return shader;
}

function programFor(gl: WebGL2RenderingContext, living: boolean) {
  const sourceFor = (source: string) => living ? source.replace("#version 300 es", "#version 300 es\n#define LIVING_SCENE") : source;
  const vertex = compile(gl, gl.VERTEX_SHADER, sourceFor(vertexSource));
  const fragment = compile(gl, gl.FRAGMENT_SHADER, sourceFor(fragmentSource));
  const program = gl.createProgram();
  if (program && vertex && fragment) {
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
  }
  if (vertex) gl.deleteShader(vertex);
  if (fragment) gl.deleteShader(fragment);
  if (program && gl.getProgramParameter(program, gl.LINK_STATUS)) return program;
  if (program) gl.deleteProgram(program);
  return null;
}

function bufferMesh(gl: WebGL2RenderingContext, values: Float32Array): Mesh | null {
  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  if (!vao || !buffer) {
    if (vao) gl.deleteVertexArray(vao);
    if (buffer) gl.deleteBuffer(buffer);
    return null;
  }
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
  let offset = 0;
  for (const [i, count] of [3, 3, 3, 2, 2].entries()) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, count, gl.FLOAT, false, stride * Float32Array.BYTES_PER_ELEMENT, offset);
    offset += count * Float32Array.BYTES_PER_ELEMENT;
  }
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  return { vao, buffer, count: values.length / stride };
}

export function infrastructureRenderer(canvas: HTMLCanvasElement, { look = "relay" }: Design = {}) {
  const living = look === "living";
  const gl = canvas.getContext("webgl2", {
    alpha: true, antialias: true, premultipliedAlpha: true, depth: true, stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  const program = programFor(gl, living);
  if (!program) return null;
  const meshes: Mesh[] = [];
  function dispose() {
    for (const mesh of meshes) {
      gl!.deleteVertexArray(mesh.vao);
      gl!.deleteBuffer(mesh.buffer);
    }
    gl!.deleteProgram(program);
  }
  for (const vertices of infrastructureGeometry(living)) {
    const mesh = bufferMesh(gl, vertices);
    if (!mesh) { dispose(); return null; }
    meshes.push(mesh);
  }

  const eye = gl.getUniformLocation(program, "uEye");
  const right = gl.getUniformLocation(program, "uRight");
  const up = gl.getUniformLocation(program, "uUp");
  const ahead = gl.getUniformLocation(program, "uAhead");
  const lensLocation = gl.getUniformLocation(program, "uLens");
  const time = gl.getUniformLocation(program, "uTime");
  const detail = gl.getUniformLocation(program, "uDetail");
  const stage = gl.getUniformLocation(program, "uStages[0]");
  const focus = living ? gl.getUniformLocation(program, "uFocus") : null;
  const incident = living ? gl.getUniformLocation(program, "uIncident") : null;
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);
  const position: Vector = [0, 0, 0];
  const weights = new Float32Array(6);
  let sx = 0, cx = 1, sy = 0, cy = 1;
  let lensX = lens, lensY = lens, paintTime = 0;

  return {
    resize(width: number, height: number, dpr: number, low: boolean) {
      const pixels = framebufferSize(width, height, dpr, low);
      if (canvas.width !== pixels.width) canvas.width = pixels.width;
      if (canvas.height !== pixels.height) canvas.height = pixels.height;
      gl.viewport(0, 0, pixels.width, pixels.height);
      gl.uniform1f(detail, low ? 0 : 1);
      if (!living) {
        lensX = lens * height / width;
        gl.uniform2f(lensLocation, lensX, lens);
      }
    },
    draw(frame: Frame) {
      weights.set(frame.stages);
      paintTime = frame.time;
      let yaw = frame.pointerX * (living ? 0.085 : 0.12);
      let pitch = frame.pointerY * (living ? 0.049 : 0.073);
      let distance = 0, targetX = 0, targetY = 0, targetZ = 0;
      if (living) {
        let litX = 0, litZ = 0;
        lensY = 0;
        for (let i = 0; i < livingCamera.length; i++) {
          const camera = livingCamera[i];
          const weight = weights[i];
          yaw += camera.yaw * weight;
          pitch += camera.pitch * weight;
          distance += camera.distance * weight;
          targetX += camera.target[0] * weight;
          targetY += camera.target[1] * weight;
          targetZ += camera.target[2] * weight;
          lensY += camera.focalLength * weight;
          litX += infrastructureAnchors[i][0].point[0] * weight;
          litZ += infrastructureAnchors[i][0].point[2] * weight;
        }
        lensX = lensY / frame.aspect;
        gl.uniform2f(lensLocation, lensX, lensY);
        gl.uniform2f(focus, litX, litZ);
        gl.uniform1f(incident, weights[4]);
      } else {
        distance = 13.18;
        targetY = 0.02;
        for (let i = 0; i < 6; i++) {
          yaw += azimuths[i] * weights[i];
          pitch += elevations[i] * weights[i];
          distance += distanceOffsets[i] * weights[i];
        }
      }
      distance = Math.max(distance, distance * 1.76 / frame.aspect);
      sx = Math.sin(yaw); cx = Math.cos(yaw); sy = Math.sin(pitch); cy = Math.cos(pitch);
      position[0] = targetX + distance * sx * cy;
      position[1] = targetY + distance * sy;
      position[2] = targetZ + distance * cx * cy;
      gl.uniform3fv(eye, position);
      gl.uniform3f(right, cx, 0, -sx);
      gl.uniform3f(up, -sx * sy, cy, -cx * sy);
      gl.uniform3f(ahead, -sx * cy, -sy, -cx * cy);
      gl.uniform1fv(stage, weights);
      gl.uniform1f(time, frame.time);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      for (const mesh of meshes) {
        gl.bindVertexArray(mesh.vao);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
      }
    },
    projectStage(index: number, marker = 0) {
      const anchor = infrastructureAnchors[index]?.[marker];
      if (!anchor) return { x: 0, y: 0, visible: false };
      const weight = weights[index];
      let [x, y, z] = anchor.point;
      // Match the same per-component transforms as the vertex program before projection.
      if (anchor.meter) {
        y = 0.73 + (y - 0.73) * (1 + weight * (0.22 + 0.22 * Math.sin(paintTime * 3.3 + anchor.lift * 4)));
      } else {
        y += anchor.lift * weight;
        if (living && index === 0) z -= 0.12 * anchor.lift * weight;
        if (living && index === 1) z -= 0.20 * anchor.lift * weight;
        if (index === 2) {
          x += (x - 2.18) * (weight * (living ? 0.22 : 0.19));
          if (living) y += anchor.lift * weights[5] * 0.26;
        }
        if (index === 4) z += weight * (x - 0.80) * (living ? 0.26 : 0.19);
        if (index === 5) x += weight * anchor.lift * 0.38;
      }
      x -= position[0];
      y -= position[1];
      z -= position[2];
      const depth = -x * sx * cy - y * sy - z * cx * cy;
      if (depth < 1 || depth > 50) return { x: 0, y: 0, visible: false };
      const horizontal = 0.5 + 0.5 * (x * cx - z * sx) * lensX / depth;
      const vertical = 0.5 - 0.5 * (-x * sx * sy + y * cy - z * cx * sy) * lensY / depth;
      return { x: horizontal, y: vertical, visible: horizontal >= 0 && horizontal <= 1 && vertical >= 0 && vertical <= 1 };
    },
    dispose,
  };
}
