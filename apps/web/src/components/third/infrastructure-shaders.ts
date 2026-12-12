export const vertexSource = `#version 300 es
precision highp float;
layout(location=0) in vec3 aPosition;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aColor;
layout(location=3) in vec2 aPart;
layout(location=4) in vec2 aUV;
uniform vec3 uEye;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uAhead;
uniform vec2 uLens;
uniform float uTime;
uniform float uStages[6];
out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out vec2 vUV;
flat out int vKind;
flat out int vStage;
out float vActive;

void main() {
  vKind = int(mod(aPart.x, 8.0));
  vStage = int(aPart.x / 8.0) - 1;
  float selectedWeight = 0.0;
  if (vStage >= 0) selectedWeight = uStages[vStage];
  vec3 pos = aPosition;
  if (vKind == 5) {
    // Telemetry meters stretch from their socket. Each bar has its own phase.
    pos.y = 0.73 + (pos.y - 0.73) * (1.0 + selectedWeight * (0.22 + 0.22 * sin(uTime * 3.3 + aPart.y * 4.0)));
  } else {
    pos.y += aPart.y * selectedWeight;
    if (vStage == 2) pos.x += (pos.x - 2.18) * (selectedWeight * 0.19);
    if (vStage == 4) pos.z += selectedWeight * (pos.x - 0.80) * 0.19;
    if (vStage == 5) pos.x += selectedWeight * aPart.y * 0.38;
  }
  vWorld = pos;
  vNormal = aNormal;
  vColor = aColor / 255.0;
  vUV = aUV;
  vActive = selectedWeight;
  vec3 offset = pos - uEye;
  float depth = dot(offset, uAhead);
  gl_Position = vec4(dot(offset, uRight) * uLens.x, dot(offset, uUp) * uLens.y, depth * 1.04082 - 2.04082, depth);
}
`;

export const fragmentSource = `#version 300 es
precision highp float;
uniform float uTime;
uniform float uDetail;
uniform vec3 uEye;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in vec2 vUV;
flat in int vKind;
flat in int vStage;
in float vActive;
out vec4 outColor;

float grid(vec2 p, float scale) {
  vec2 q = p / scale;
  vec2 wave = abs(fract(q - 0.5) - 0.5) / max(fwidth(q), vec2(0.0001));
  return 1.0 - min(min(wave.x, wave.y), 1.0);
}

float hash(vec2 p){
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float contact(vec2 p, vec2 center, vec2 halfSize) {
  return 1.0 - smoothstep(0.0, 0.30, length(max(abs(p - center) - halfSize, vec2(0.0))));
}

void main() {
  if (vKind == 3) {
    vec2 p = vWorld.xz;
    float vignette = 1.0 - smoothstep(2.5, 10.5, length(p * vec2(0.83, 1.2)));
    float illumination = exp(-length((p+vec2(1.8, 0.9)) * vec2(0.21, 0.34)));
    float shadow = exp(-length((p-vec2(0.7, 0.48)) * vec2(0.36, 0.61)) * 2.8);
    float lattice = grid(p, 0.5) * 0.19 + grid(p, 2.0) * 0.18;
    float alpha = max(0.0, min(0.72, vignette * (0.12 + illumination * 0.34 + lattice)));
    vec3 ground = mix(vec3(0.025, 0.043, 0.061), vec3(0.16, 0.28, 0.34), lattice);
    ground *= (1.0 - shadow * 0.9);
    outColor = vec4(ground * alpha, alpha);
    return;
  }
  if (vKind == 2) {
    // The narrow rail carries the active stage pulse. The wider falloff is its halo.
    float middle = abs(vUV.y * 2.0 - 1.0);
    float edge = 1.0 - smoothstep(0.07, 0.40, middle);
    float halo = 1.0 - smoothstep(0.12, 0.97, middle);
    float flow = 0.46 + smoothstep(0.40, 0.93, sin(vUV.x * 5.5 - uTime * 4.2)) * 0.54;
    float opacity = (halo * 0.18 + edge * 0.68) * (0.55 + vActive * (flow * 0.84 + 0.13));
    opacity = min(opacity, 1.0);
    outColor = vec4(mix(vColor * 0.6, vColor, vActive) * opacity, opacity);
    return;
  }

  vec3 normal = normalize(vNormal);
  vec3 key = normalize(vec3(-0.57, 1.0, 0.54));
  vec3 rim = normalize(vec3(0.79, 0.48, -0.68));
  vec3 viewer = normalize(uEye - vWorld);
  float direct = max(dot(normal, key), 0.0);
  float fill = max(dot(normal, rim), 0.0);
  float fleck = vKind == 4 ? 27.0 : 19.0;
  float gloss = pow(max(dot(normalize(viewer + key), normal), 0.0), fleck);
  float graze = pow(1.0 - abs(dot(normal, viewer)), 3.25);
  float softOcclusion = mix(0.51, 1.0, smoothstep(0.02, 0.80, vWorld.y));
  vec3 color = vColor * (0.32 + direct * 0.74 + fill * 0.24) * softOcclusion;
  color += vec3(0.42, 0.68, 0.75) * (gloss * 0.24 + fill * 0.12 + graze * 0.12);

  if (vKind == 1) {
    vec2 p = vWorld.xz;
    float shadow = max(contact(p, vec2(-3.72,-0.75), vec2(1.14,0.90)),
      contact(p, vec2(-0.74,-0.92), vec2(1.56,1.23)));
    shadow = max(max(shadow, contact(p, vec2(2.18,-0.79), vec2(1.25,1.15))),
      contact(p, vec2(0.80,1.63), vec2(1.02,0.61)));
    color *= 1.0 - shadow * 0.42 * abs(normal.y);
    float inlay = grid(vWorld.xz, 0.43) * 0.052 + grid(vWorld.xz, 1.72) * 0.039;
    color += vec3(0.59, 0.81, 0.85) * inlay * abs(normal.y);
  }
  if (uDetail > 0.5 && vKind <= 4) {
    vec2 brushed = floor(vec2(vWorld.x, vWorld.z + vWorld.y * 0.3) * vec2(38.0, 96.0));
    color *= 0.96 + 0.065 * hash(brushed);
  }
  if (vKind >= 5) {
    float indicator = 0.59 + vActive * 0.47;
    color = mix(color, vColor * indicator, 0.84);
  } else if (vStage >= 0) {
    vec3 tint = vStage == 4 ? vec3(0.82, 0.34, 0.22) : vec3(0.35, 0.77, 0.94);
    color += tint * vActive * (0.02 + graze * 0.09);
  }
  outColor = vec4(color, 1.0);
}
`;
