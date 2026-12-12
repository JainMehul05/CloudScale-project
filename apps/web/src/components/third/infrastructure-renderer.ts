import { infrastructureGeometry, stride } from "./infrastructure-geometry";
import { fragmentSource, vertexSource } from "./infrastructure-shaders";

const lens = 1 / Math.tan((38 * Math.PI) / 360);
const azimuths = [-0.53, -0.46, -0.36, -0.28, -0.38, -0.49];
const elevations = [0.58, 0.56, 0.58, 0.70, 0.66, 0.65];
const distanceOffsets = [0, 0.32, -0.15, 0.12, -0.17, 0.19];

type Mesh = { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number };
type Vector = [number, number, number];
type Frame = { stages: Float32Array; pointerX: number; pointerY: number; time: number; aspect: number };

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

function programFor(gl: WebGL2RenderingContext) {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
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

export function infrastructureRenderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", {
    alpha: true, antialias: true, premultipliedAlpha: true, depth: true, stencil: false,
    powerPreference: "low-power",
  });
  if (!gl) return null;
  const program = programFor(gl);
  if (!program) return null;
  const meshes: Mesh[] = [];
  function dispose() {
    for (const mesh of meshes) {
      gl!.deleteVertexArray(mesh.vao);
      gl!.deleteBuffer(mesh.buffer);
    }
    gl!.deleteProgram(program);
  }
  for (const vertices of infrastructureGeometry()) {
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
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);
  const position: Vector = [0, 0, 0];

  return {
    resize(width: number, height: number, dpr: number, low: boolean) {
      const pixels = framebufferSize(width, height, dpr, low);
      if (canvas.width !== pixels.width) canvas.width = pixels.width;
      if (canvas.height !== pixels.height) canvas.height = pixels.height;
      gl.viewport(0, 0, pixels.width, pixels.height);
      gl.uniform1f(detail, low ? 0 : 1);
      gl.uniform2f(lensLocation, lens * height / width, lens);
    },
    draw(frame: Frame) {
      let yaw = frame.pointerX * 0.12, pitch = frame.pointerY * 0.073, distance = 13.18;
      for (let i = 0; i < 6; i++) {
        yaw += azimuths[i] * frame.stages[i];
        pitch += elevations[i] * frame.stages[i];
        distance += distanceOffsets[i] * frame.stages[i];
      }
      distance = Math.max(distance, distance * 1.76 / frame.aspect);
      const sx = Math.sin(yaw), cx = Math.cos(yaw), sy = Math.sin(pitch), cy = Math.cos(pitch);
      position[0] = distance * sx * cy;
      position[1] = 0.02 + distance * sy;
      position[2] = distance * cx * cy;
      gl.uniform3fv(eye, position);
      gl.uniform3f(right, cx, 0, -sx);
      gl.uniform3f(up, -sx * sy, cy, -cx * sy);
      gl.uniform3f(ahead, -sx * cy, -sy, -cx * cy);
      gl.uniform1fv(stage, frame.stages);
      gl.uniform1f(time, frame.time);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      for (const mesh of meshes) {
        gl.bindVertexArray(mesh.vao);
        gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
      }
    },
    dispose,
  };
}
