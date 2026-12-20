import {
  ImageLayer,
  Layer,
  SceneState,
  ShapeLayer,
  SvgLayer,
  TextLayer,
  VideoLayer,
} from '../types';
import {
  evaluateSceneLayers,
  getLayerCenterPx,
  InteractiveRuntimeOverride,
} from './easing';

export type { InteractiveRuntimeOverride };

const MAX_SHAPES = 20;

export const VERTEX_SHADER = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

// Separable 9-tap Gaussian Blur shader for silky-smooth multi-level FBO blur pyramid
export const BLUR_FRAG_SHADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec2 uDir; // (stepX / w, 0) or (0, stepY / h)

void main() {
  vec4 acc = texture(uTex, vUv) * 0.2270270270;
  acc += texture(uTex, vUv + uDir * 1.3846153846) * 0.3162162162;
  acc += texture(uTex, vUv - uDir * 1.3846153846) * 0.3162162162;
  acc += texture(uTex, vUv + uDir * 3.2307692308) * 0.0702702703;
  acc += texture(uTex, vUv - uDir * 3.2307692308) * 0.0702702703;
  fragColor = acc;
}
`;

export const FRAGMENT_SHADER = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uBgTex;
uniform sampler2D uBlur1; // ~6px silky blur
uniform sampler2D uBlur2; // ~18px silky blur
uniform sampler2D uBlur3; // ~46px silky blur

uniform sampler2D uGlassTextTex;     // crisp alpha mask of liquid-glass / frosted text & SVG
uniform sampler2D uGlassTextSoftTex; // blurred mask for smooth bevel normals
uniform sampler2D uMaskMediaTex;     // clipping mask media texture (photo/video inside shapes!)
uniform int uHasGlassText;
// Custom editable polygon vertices (up to 8 normalized -1..1 vertices)
uniform int uCustomPolyCount;
uniform vec2 uCustomPolyPts[8];
// x: material (0=liquid-glass, 1=frosted), y: blur, z: refraction, w: chromatic
uniform vec4 uGlassTextMat0;
// x: specular, y: tintOpacity, z: glow, w: opacity
uniform vec4 uGlassTextMat1;
uniform vec4 uGlassTextColor;
uniform vec4 uGlassTextGlowColor;

uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uPost;  // x: grain, y: vignette, z: chromatic
uniform vec3 uPost2; // x: ripple (0..100), y: wave (0..100), z: bloom (0..100)

uniform int uShapeCount;
uniform vec4 uGeom0[${MAX_SHAPES}]; // cx, cy, halfW, halfH (px)
uniform vec4 uGeom1[${MAX_SHAPES}]; // rotRad, cornerRadius, shapeKind (0..9), sides
uniform vec4 uGeom2[${MAX_SHAPES}]; // innerRatio, mergeGroup (0..4), mergeStrength, opacity
uniform vec4 uMat0[${MAX_SHAPES}];  // materialKind (0=glass,1=frosted,2=gradient,3=solid), blur, refraction, chromatic
uniform vec4 uMat1[${MAX_SHAPES}];  // thickness, specular, tintOpacity, gradientAngleRad
uniform vec4 uMat2[${MAX_SHAPES}];  // glow, strokeWidth, tiltXRad, tiltYRad
uniform vec4 uColor1[${MAX_SHAPES}];
uniform vec4 uColor2[${MAX_SHAPES}];
uniform vec4 uGlowColor[${MAX_SHAPES}];
uniform vec4 uStrokeColor[${MAX_SHAPES}];

const float PI = 3.14159265359;

mat2 rot2d(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c);
}

float sdRoundedBox(vec2 p, vec2 b, float r) {
  float cr = min(r, min(b.x, b.y));
  vec2 q = abs(p) - b + cr;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - cr;
}

float sdEllipseApprox(vec2 p, vec2 ab) {
  vec2 q = p / max(ab, vec2(1.0));
  float k0 = length(q);
  if (k0 < 1e-4) return -min(ab.x, ab.y);
  float k1 = length(q / max(ab, vec2(1.0)));
  return k0 * (k0 - 1.0) / max(k1, 1e-5);
}

float sdPolygon(vec2 p, float r, float n, float roundR) {
  float an = PI / max(n, 3.0);
  float a = atan(p.y, p.x);
  float sector = floor(a / (2.0 * an) + 0.5);
  float angle = a - sector * 2.0 * an;
  vec2 q = length(p) * vec2(cos(angle), abs(sin(angle)));
  float apothem = r * cos(an);
  float cr = min(roundR, apothem * 0.45);
  float d = q.x - (apothem - cr);
  float edgeY = (apothem - cr) * tan(an);
  if (q.y > edgeY) {
    d = length(q - vec2(apothem - cr, edgeY));
  }
  return d - cr;
}

float sdStar(vec2 p, float r, float n, float innerRatio, float roundR) {
  float an = PI / max(n, 3.0);
  float bn = mod(atan(p.x, p.y), 2.0 * an) - an;
  vec2 q = length(p) * vec2(cos(bn), abs(sin(bn)));
  float rf = clamp(innerRatio, 0.15, 0.9);
  vec2 p1 = vec2(r, 0.0);
  vec2 p2 = vec2(r * rf * cos(an), r * rf * sin(an));
  vec2 e = p2 - p1;
  vec2 w = q - p1;
  vec2 b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-5), 0.0, 1.0);
  float d = length(b);
  float crossVal = e.y * w.x - e.x * w.y;
  float s = crossVal < 0.0 ? -1.0 : 1.0;
  return s * d - min(roundR, r * 0.2);
}

float sdSquircle(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) / max(b, vec2(1.0));
  float n = mix(3.2, 6.0, clamp(1.0 - r / max(min(b.x, b.y), 1.0), 0.0, 1.0));
  float d = pow(pow(max(q.x, 1e-5), n) + pow(max(q.y, 1e-5), n), 1.0 / n) - 1.0;
  return d * min(b.x, b.y);
}

float sdRing(vec2 p, vec2 ab, float innerRatio) {
  float rOuter = min(ab.x, ab.y);
  float thick = clamp(innerRatio, 0.08, 0.85) * rOuter * 0.5;
  float rMid = rOuter - thick;
  return abs(length(p) - rMid) - thick;
}

float sdHeart(vec2 p, vec2 ab) {
  float s = min(ab.x, ab.y) * 1.18;
  vec2 q = vec2(abs(p.x), -p.y + s * 0.45) / max(s, 1.0);
  if (q.y + q.x > 1.0) {
    return (sqrt(dot(q - vec2(0.25, 0.75), q - vec2(0.25, 0.75))) - sqrt(2.0) / 4.0) * s;
  }
  vec2 a = q - vec2(0.0, 1.0);
  vec2 b = q - 0.5 * max(q.x + q.y, 0.0);
  return sqrt(min(dot(a, a), dot(b, b))) * sign(q.x - q.y) * s;
}

float sdDiamond(vec2 p, vec2 b, float r) {
  vec2 q = abs(p);
  float k = clamp(r / max(min(b.x, b.y), 1.0), 0.0, 0.75);
  // 4-point sparkle/rhombus controlled by cornerRadius
  float expN = mix(0.62, 1.35, k);
  vec2 u = q / max(b, vec2(1.0));
  float d = pow(pow(max(u.x, 1e-5), expN) + pow(max(u.y, 1e-5), expN), 1.0 / expN) - 1.0;
  return d * min(b.x, b.y) * 0.65;
}

float sdBlob(vec2 p, vec2 ab, float time) {
  float a = atan(p.y, p.x);
  // Dampen angular wobble smoothly near center so interior normals never pinch into radial spokes
  float rNorm = length(p / max(ab, vec2(1.0)));
  float wAmt = smoothstep(0.18, 0.75, rNorm);
  float wobble = 1.0 + wAmt * (
    0.11 * sin(a * 3.0 + time * 1.9)
    + 0.07 * cos(a * 5.0 - time * 1.3)
    + 0.04 * sin(a * 2.0 + time * 2.7)
  );
  vec2 scaled = ab * wobble;
  return sdEllipseApprox(p, scaled);
}

float sdCustomPoly(vec2 p, vec2 b, float roundR) {
  int n = clamp(uCustomPolyCount, 3, 8);
  vec2 v0 = uCustomPolyPts[0] * b;
  float d = dot(p - v0, p - v0);
  float s = 1.0;
  for (int i = 0; i < 8; i++) {
    if (i >= n) break;
    int j = (i == 0) ? (n - 1) : (i - 1);
    vec2 vi = uCustomPolyPts[i] * b;
    vec2 vj = uCustomPolyPts[j] * b;
    vec2 e = vj - vi;
    vec2 w = p - vi;
    vec2 bb = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-5), 0.0, 1.0);
    d = min(d, dot(bb, bb));
    bvec3 c = bvec3(p.y >= vi.y, p.y < vj.y, e.x * w.y > e.y * w.x);
    if (all(c) || all(not(c))) s *= -1.0;
  }
  return s * sqrt(max(d, 0.0)) - min(roundR, min(b.x, b.y) * 0.45);
}

float evalShapeSDF(int i, vec2 px) {
  vec4 g0 = uGeom0[i];
  vec4 g1 = uGeom1[i];
  vec4 g2 = uGeom2[i];
  vec4 m2 = uMat2[i];

  vec2 p = rot2d(-g1.x) * (px - g0.xy);
  vec2 halfSize = max(g0.zw, vec2(2.0));

  // Pseudo-3D perspective tilt (Rotate X / Rotate Y)
  float tx = m2.z;
  float ty = m2.w;
  if (abs(tx) > 0.002 || abs(ty) > 0.002) {
    float perspDen = max(max(halfSize.x, halfSize.y) * 2.6, 120.0);
    float persp = clamp(1.0 + (p.x * sin(ty) - p.y * sin(tx)) / perspDen, 0.45, 2.2);
    p *= persp;
    p.x /= max(cos(ty), 0.35);
    p.y /= max(cos(tx), 0.35);
  }

  float cr = g1.y;
  int kind = int(g1.z + 0.5);
  float sides = g1.w;
  float inner = g2.x;

  if (kind == 0) return sdRoundedBox(p, halfSize, cr);
  if (kind == 1) return sdEllipseApprox(p, halfSize);
  if (kind == 2) {
    float capR = cr >= 0.0 ? min(cr, min(halfSize.x, halfSize.y)) : min(halfSize.x, halfSize.y);
    return sdRoundedBox(p, halfSize, capR);
  }
  if (kind == 3) return sdPolygon(p, min(halfSize.x, halfSize.y), sides, cr);
  if (kind == 4) return sdStar(p, min(halfSize.x, halfSize.y), sides, inner, cr);
  if (kind == 5) return sdSquircle(p, halfSize, cr);
  if (kind == 6) return sdRing(p, halfSize, inner);
  if (kind == 7) return sdHeart(p, halfSize);
  if (kind == 8) return sdDiamond(p, halfSize, cr);
  if (kind == 9) return sdBlob(p, halfSize, uTime);
  return sdCustomPoly(p, halfSize, cr);
}

vec2 sminBlend(float a, float b, float k) {
  if (k <= 0.5) {
    return a < b ? vec2(a, 0.0) : vec2(b, 1.0);
  }
  float h = max(k - abs(a - b), 0.0) / k;
  float m = h * h * 0.5;
  float s = m * k * 0.5;
  return (a < b) ? vec2(a - s, m) : vec2(b - s, 1.0 - m);
}

// 4-tap tent filter for low-res blur pyramid levels (eliminates bilinear grid/block artifacts at high blur/refraction)
vec3 sampleSmoothBlur3(vec2 uv) {
  vec2 px = 4.0 / uResolution;
  return 0.25 * (
    texture(uBlur3, uv + vec2(-px.x, -px.y)).rgb +
    texture(uBlur3, uv + vec2( px.x, -px.y)).rgb +
    texture(uBlur3, uv + vec2(-px.x,  px.y)).rgb +
    texture(uBlur3, uv + vec2( px.x,  px.y)).rgb
  );
}

// Multi-level pyramid lookup: 100% silky creamy blur, ZERO pixelation or bilinear grid
vec3 sampleBgPyramid(vec2 uv, float blurPx) {
  if (blurPx <= 0.25) {
    return texture(uBgTex, uv).rgb;
  } else if (blurPx < 7.0) {
    float t = smoothstep(0.0, 7.0, blurPx);
    return mix(texture(uBgTex, uv).rgb, texture(uBlur1, uv).rgb, t);
  } else if (blurPx < 20.0) {
    float t = smoothstep(7.0, 20.0, blurPx);
    return mix(texture(uBlur1, uv).rgb, texture(uBlur2, uv).rgb, t);
  } else {
    float t = smoothstep(20.0, 52.0, blurPx);
    return mix(texture(uBlur2, uv).rgb, sampleSmoothBlur3(uv), t);
  }
}

vec3 sampleBlurredChromatic(vec2 uv, float blurPx, vec2 chromaShift) {
  if (dot(chromaShift, chromaShift) < 1e-10) {
    return sampleBgPyramid(uv, blurPx);
  }
  float r = sampleBgPyramid(uv + chromaShift, blurPx).r;
  float g = sampleBgPyramid(uv, blurPx).g;
  float b = sampleBgPyramid(uv - chromaShift, blurPx).b;
  return vec3(r, g, b);
}

struct ShadeParams {
  float matKind;
  float blur;
  float refraction;
  float chromatic;
  float thickness;
  float specular;
  float tintOpacity;
  float glow;
  float strokeWidth;
  float tiltX;
  float tiltY;
  float opacity;
  vec3 fillColor;
  vec3 glowColor;
  vec3 strokeColor;
};

vec3 evalFillColor(int i, vec2 px) {
  vec4 g0 = uGeom0[i];
  vec4 m1 = uMat1[i];
  float matKind = uMat0[i].x;
  vec3 c1 = uColor1[i].rgb;
  vec3 c2 = uColor2[i].rgb;
  if (matKind < 2.5 && matKind > 1.5) {
    vec2 p = rot2d(-m1.w) * (px - g0.xy);
    float span = max(g0.z + g0.w, 10.0);
    float t = clamp(p.x / span + 0.5, 0.0, 1.0);
    return mix(c1, c2, t);
  }
  return c1;
}

ShadeParams makeParams(int i, vec2 px) {
  ShadeParams p;
  p.matKind = uMat0[i].x;
  p.blur = uMat0[i].y;
  p.refraction = uMat0[i].z;
  p.chromatic = uMat0[i].w;
  p.thickness = uMat1[i].x;
  p.specular = uMat1[i].y;
  p.tintOpacity = uMat1[i].z;
  p.glow = uMat2[i].x;
  p.strokeWidth = uMat2[i].y;
  p.tiltX = uMat2[i].z;
  p.tiltY = uMat2[i].w;
  p.opacity = uGeom2[i].w;
  p.fillColor = evalFillColor(i, px);
  p.glowColor = uGlowColor[i].rgb;
  p.strokeColor = uStrokeColor[i].rgb;
  return p;
}

ShadeParams mixParams(ShadeParams a, ShadeParams b, float t) {
  ShadeParams p;
  p.matKind = t < 0.5 ? a.matKind : b.matKind;
  p.blur = mix(a.blur, b.blur, t);
  p.refraction = mix(a.refraction, b.refraction, t);
  p.chromatic = mix(a.chromatic, b.chromatic, t);
  p.thickness = mix(a.thickness, b.thickness, t);
  p.specular = mix(a.specular, b.specular, t);
  p.tintOpacity = mix(a.tintOpacity, b.tintOpacity, t);
  p.glow = mix(a.glow, b.glow, t);
  p.strokeWidth = mix(a.strokeWidth, b.strokeWidth, t);
  p.tiltX = mix(a.tiltX, b.tiltX, t);
  p.tiltY = mix(a.tiltY, b.tiltY, t);
  p.opacity = mix(a.opacity, b.opacity, t);
  p.fillColor = mix(a.fillColor, b.fillColor, t);
  p.glowColor = mix(a.glowColor, b.glowColor, t);
  p.strokeColor = mix(a.strokeColor, b.strokeColor, t);
  return p;
}

float evalGroupSDF(int group, vec2 px) {
  float d = 1e6;
  bool first = true;
  for (int i = 0; i < ${MAX_SHAPES}; i++) {
    if (i >= uShapeCount) break;
    int mg = int(uGeom2[i].y + 0.5);
    if (mg != group) continue;
    float di = evalShapeSDF(i, px);
    if (first) {
      d = di;
      first = false;
    } else {
      float k = uGeom2[i].z;
      d = sminBlend(d, di, k).x;
    }
  }
  return d;
}

vec3 shadeObject(vec3 underCol, vec2 uv, vec2 px, float d, vec2 grad, ShadeParams p) {
  vec3 col = underCol;

  // Soft elevation shadow for glass / frosted
  if (p.matKind < 1.5) {
    float shadow = exp(-max(d, 0.0) * 0.024) * 0.34 * p.opacity;
    col *= (1.0 - shadow * smoothstep(-3.0, 26.0, d));
  }

  // Outer glow
  if (p.glow > 0.5) {
    float gRadius = p.glow * 1.45 + 5.0;
    float glowAmt = exp(-max(d, 0.0) / gRadius) * (p.glow / 100.0) * 0.85 * p.opacity;
    col += p.glowColor * glowAmt;
  }

  // Anti-aliased inside mask
  float mask = smoothstep(1.1, -0.9, d) * p.opacity;
  if (mask > 0.001) {
    vec3 surface = p.fillColor;
    float gLen = length(grad);
    // Smoothly attenuate normals near interior SDF medial-axis creases (where |grad| drops toward 0),
    // eliminating diagonal X / star / mesh grid artifacts inside Liquid Glass at any thickness or refraction!
    float normalConf = smoothstep(0.25, 3.6, gLen);
    vec2 n = gLen > 1e-4 ? (grad / max(gLen, 3.6)) : vec2(0.0);

    if (p.matKind < 0.5) {
      // === SILKY LIQUID GLASS (ZERO CREASE OR GRID ARTIFACTS) ===
      float depth = max(-d, 0.0);
      float bevelWidth = max(p.thickness * 0.92 + 12.0, 14.0);
      // C2-continuous smooth dome curve: 1 at rim, smoothly 0 inside & damped on medial-axis creases
      float tRim = smoothstep(0.0, 1.0, clamp(1.0 - depth / bevelWidth, 0.0, 1.0));
      float lensCurve = tRim * tRim * normalConf;

      // Controlled lens refraction offset (clamped smoothly to avoid UV folding)
      float refractPx = (p.refraction * 0.46) * (lensCurve * 0.92 + 0.06 * tRim * normalConf);
      vec2 refractUv = uv - n * (refractPx / uResolution);

      // Smooth RGB chromatic dispersion strongest at curved rim
      vec2 chromaShift = n * ((p.chromatic * 0.10) * (0.14 + lensCurve * 1.05) / uResolution);
      vec3 glassBg = sampleBlurredChromatic(refractUv, p.blur, chromaShift);

      // Tint + slight optical clarity boost
      glassBg = mix(glassBg, p.fillColor, p.tintOpacity * 0.45);
      glassBg *= 1.0 + 0.06 * lensCurve;

      // Studio dual rim highlights (dynamically shift with 3D tilt, faded cleanly near creases)
      vec2 lightDir1 = normalize(vec2(-0.68 + sin(p.tiltY) * 0.9, -0.73 + sin(p.tiltX) * 0.9));
      vec2 lightDir2 = normalize(vec2(0.70 - sin(p.tiltY) * 0.7, 0.71 - sin(p.tiltX) * 0.7));
      float safeRim = max(tRim, 1e-4);
      float spec1 = pow(max(dot(-n, lightDir1), 1e-4), 3.0) * pow(safeRim, 2.2) * normalConf;
      float spec2 = pow(max(dot(-n, lightDir2), 1e-4), 4.0) * pow(safeRim, 2.8) * 0.58 * normalConf;
      float fresnelEdge = smoothstep(bevelWidth * 0.24, 0.0, depth) * 0.34;

      float specStrength = p.specular / 100.0;
      vec3 rimLight = vec3(1.0, 0.99, 1.0) * (spec1 * 1.2 + spec2 * 0.9 + fresnelEdge) * specStrength;
      float innerShade = pow(max(dot(n, lightDir1), 1e-4), 2.0) * pow(safeRim, 2.4) * 0.16 * specStrength * normalConf;

      surface = glassBg + rimLight - vec3(innerShade);
    } else if (p.matKind < 1.5) {
      // === SILKY FROSTED BLUR ===
      vec2 chromaShift = vec2(p.chromatic * 0.03) / uResolution;
      vec3 frosted = sampleBlurredChromatic(uv, max(p.blur, 3.0), chromaShift);
      surface = mix(frosted, p.fillColor, p.tintOpacity * 0.48);
      float edge = smoothstep(2.2, 0.0, abs(d)) * (p.specular / 100.0) * 0.45;
      surface += vec3(edge);
    } else if (p.matKind > 3.5) {
      // === MEDIA CLIPPING MASK (Photo / Video playing inside the shape & metaballs!) ===
      surface = texture(uMaskMediaTex, uv).rgb;
      if (p.specular > 1.0) {
        float depth = max(-d, 0.0);
        float rim = smoothstep(22.0, 0.0, depth) * max(dot(-n, normalize(vec2(-0.6, -0.8))), 0.0);
        surface += vec3(rim * (p.specular / 100.0) * 0.4);
      }
    } else {
      // === GRADIENT / SOLID ===
      surface = p.fillColor;
      if (p.specular > 1.0) {
        float depth = max(-d, 0.0);
        float rim = smoothstep(26.0, 0.0, depth) * max(dot(-n, normalize(vec2(-0.6, -0.8))), 0.0);
        surface += vec3(rim * (p.specular / 100.0) * 0.35);
      }
    }

    if (p.strokeWidth > 0.25) {
      float sw = p.strokeWidth;
      float strokeMask = smoothstep(sw + 0.8, sw - 0.5, abs(d + sw * 0.5));
      surface = mix(surface, p.strokeColor, strokeMask * 0.95);
    }

    col = mix(col, surface, mask);
  }

  return col;
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);

  // Global Wave Distortion & Concentric Ripple (warps background, glass & shapes cohesively)
  if (uPost2.y > 0.5) {
    float wAmt = (uPost2.y / 100.0) * 0.018;
    uv.x += sin(uv.y * 14.0 + uTime * 2.8) * wAmt;
    uv.y += cos(uv.x * 11.0 - uTime * 2.2) * wAmt * 0.7;
  }
  if (uPost2.x > 0.5) {
    vec2 dc = uv - 0.5;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    float rDist = length(dc * vec2(aspect, 1.0));
    float rip = sin(rDist * 34.0 - uTime * 5.2) * exp(-rDist * 2.4) * (uPost2.x / 100.0) * 0.022;
    uv += normalize(dc + vec2(1e-4)) * rip;
  }
  uv = clamp(uv, 0.001, 0.999);
  vec2 px = uv * uResolution;

  vec3 col = texture(uBgTex, uv).rgb;

  // 1) Individual shapes (mergeGroup == 0) with distance culling & inside-only central-difference normals
  for (int i = 0; i < ${MAX_SHAPES}; i++) {
    if (i >= uShapeCount) break;
    int mg = int(uGeom2[i].y + 0.5);
    if (mg != 0) continue;
    float d = evalShapeSDF(i, px);
    float maxReach = max(uMat2[i].x * 5.0 + 48.0, 56.0);
    if (d > maxReach) continue;
    vec2 grad = vec2(0.0, -1.0);
    if (d < 2.0) {
      float eps = 2.0;
      float dx = evalShapeSDF(i, px + vec2(eps, 0.0)) - evalShapeSDF(i, px - vec2(eps, 0.0));
      float dy = evalShapeSDF(i, px + vec2(0.0, eps)) - evalShapeSDF(i, px - vec2(0.0, eps));
      grad = vec2(dx, dy);
    }
    ShadeParams sp = makeParams(i, px);
    col = shadeObject(col, uv, px, d, grad, sp);
  }

  // 2) Merged metaball groups (mergeGroup == 1..4) with inside-only gradient evaluation
  for (int g = 1; g <= 4; g++) {
    float d = 1e6;
    bool hasAny = false;
    ShadeParams accP = ShadeParams(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, vec3(0.0), vec3(0.0), vec3(1.0));

    for (int i = 0; i < ${MAX_SHAPES}; i++) {
      if (i >= uShapeCount) break;
      int mg = int(uGeom2[i].y + 0.5);
      if (mg != g) continue;
      float di = evalShapeSDF(i, px);
      ShadeParams pi = makeParams(i, px);
      if (!hasAny) {
        d = di;
        accP = pi;
        hasAny = true;
      } else {
        float k = uGeom2[i].z;
        vec2 res = sminBlend(d, di, k);
        d = res.x;
        accP = mixParams(accP, pi, res.y);
      }
    }

    if (hasAny) {
      float maxReach = max(accP.glow * 5.0 + 48.0, 56.0);
      if (d <= maxReach) {
        vec2 grad = vec2(0.0, -1.0);
        if (d < 2.0) {
          float eps = 2.2;
          float dx = evalGroupSDF(g, px + vec2(eps, 0.0)) - evalGroupSDF(g, px - vec2(eps, 0.0));
          float dy = evalGroupSDF(g, px + vec2(0.0, eps)) - evalGroupSDF(g, px - vec2(0.0, eps));
          grad = vec2(dx, dy);
        }
        col = shadeObject(col, uv, px, d, grad, accP);
      }
    }
  }

  // 3) LIQUID GLASS / FROSTED TEXT PASS (transparent refractive typography!)
  if (uHasGlassText == 1) {
    float mask = texture(uGlassTextTex, uv).a;
    float soft = texture(uGlassTextSoftTex, uv).a;

    // Outer glow around glass letters
    float gAmt = uGlassTextMat1.z;
    if (gAmt > 0.5 && soft > 0.005) {
      col += uGlassTextGlowColor.rgb * soft * (gAmt / 60.0) * 0.55 * (1.0 - mask) * uGlassTextMat1.w;
    }

    if (mask > 0.004) {
      vec2 stepUv = 2.5 / uResolution;
      float gx = texture(uGlassTextSoftTex, uv + vec2(stepUv.x, 0.0)).a
               - texture(uGlassTextSoftTex, uv - vec2(stepUv.x, 0.0)).a;
      float gy = texture(uGlassTextSoftTex, uv + vec2(0.0, stepUv.y)).a
               - texture(uGlassTextSoftTex, uv - vec2(0.0, stepUv.y)).a;
      vec2 grad = vec2(-gx, -gy);
      float gLen = length(grad);
      vec2 n = gLen > 1e-4 ? (grad / gLen) : vec2(0.0, -1.0);
      float rim = clamp(gLen * 4.5, 0.0, 1.0);

      float matKind = uGlassTextMat0.x;
      float blurPx = uGlassTextMat0.y;
      float refr = uGlassTextMat0.z;
      float chroma = uGlassTextMat0.w;
      float spec = uGlassTextMat1.x / 100.0;
      float tintOp = uGlassTextMat1.y;
      float op = uGlassTextMat1.w;

      vec3 glassCol;
      if (matKind < 0.5) {
        // Liquid Glass Text
        vec2 refractUv = uv - n * ((refr * 0.34 * (0.25 + rim)) / uResolution);
        vec2 chromaShift = n * ((chroma * 0.09 * (0.3 + rim)) / uResolution);
        glassCol = sampleBlurredChromatic(refractUv, blurPx, chromaShift);
        glassCol = mix(glassCol, uGlassTextColor.rgb, tintOp * 0.45);

        vec2 l1 = normalize(vec2(-0.68, -0.73));
        vec2 l2 = normalize(vec2(0.7, 0.7));
        float sp1 = pow(max(dot(-n, l1), 1e-4), 2.5) * rim;
        float sp2 = pow(max(dot(-n, l2), 1e-4), 3.0) * rim * 0.55;
        float edgeRim = smoothstep(0.15, 0.85, rim) * 0.42;
        glassCol += vec3(1.0) * (sp1 * 1.15 + sp2 * 0.85 + edgeRim) * spec;
      } else {
        // Frosted Blur Text (0px blur supported cleanly!)
        vec2 chromaShift = vec2(chroma * 0.03) / uResolution;
        glassCol = sampleBlurredChromatic(uv, max(blurPx, 0.0), chromaShift);
        glassCol = mix(glassCol, uGlassTextColor.rgb, tintOp * 0.55);
        glassCol += vec3(rim * 0.42 * spec);
      }

      col = mix(col, glassCol, mask * op);
    }
  }

  // Post-processing
  if (uPost2.z > 0.5) {
    // Scene Glow / Bloom: soft bright-pass halo from blur pyramid + local highlights
    vec3 bloomTap = 0.55 * texture(uBlur2, uv).rgb + 0.45 * sampleSmoothBlur3(uv);
    vec3 hiBlur = max(bloomTap - vec3(0.32), vec3(0.0));
    vec3 hiSelf = max(col - vec3(0.58), vec3(0.0));
    col += (hiBlur * 1.15 + hiSelf * 0.65) * (uPost2.z / 100.0) * 0.92;
  }

  if (uPost.z > 0.5) {
    vec2 center = uv - 0.5;
    float ca = (uPost.z / 100.0) * 0.004 * length(center);
    float r = texture(uBgTex, uv + center * ca).r;
    float b = texture(uBgTex, uv - center * ca).b;
    col = mix(col, vec3(r, col.g, b), 0.16 * (uPost.z / 100.0));
  }

  if (uPost.y > 0.5) {
    float dist = length((uv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0));
    float vig = smoothstep(0.96, 0.25, dist);
    col *= mix(1.0, vig, (uPost.y / 100.0) * 0.72);
  }

  if (uPost.x > 0.5) {
    float n = hash12(px + fract(uTime * 13.37) * 512.0) - 0.5;
    col += n * (uPost.x / 100.0) * 0.13;
  }

  fragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0');
  const num = parseInt(full.slice(0, 6), 16);
  return [((num >> 16) & 255) / 255, ((num >> 8) & 255) / 255, (num & 255) / 255];
}

function shapeKindToInt(kind: ShapeLayer['shapeKind']): number {
  switch (kind) {
    case 'rect': return 0;
    case 'circle': return 1;
    case 'capsule': return 2;
    case 'polygon': return 3;
    case 'star': return 4;
    case 'squircle': return 5;
    case 'ring': return 6;
    case 'heart': return 7;
    case 'diamond': return 8;
    case 'blob': return 9;
    case 'custom-poly': return 10;
  }
}

function materialKindToInt(mat: ShapeLayer['material']): number {
  switch (mat) {
    case 'liquid-glass': return 0;
    case 'frosted': return 1;
    case 'gradient': return 2;
    case 'solid': return 3;
    case 'media-mask': return 4;
  }
}

interface FboTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

export interface WebGLGpuInfo {
  renderer: string;
  vendor: string;
  isSoftware: boolean;
}

export class LiquidWebGLRenderer {
  public readonly gpuInfo: WebGLGpuInfo;
  private glCanvas: HTMLCanvasElement;
  private bgCanvas: HTMLCanvasElement;
  private bgCtx: CanvasRenderingContext2D;
  private textMaskCanvas: HTMLCanvasElement;
  private textMaskCtx: CanvasRenderingContext2D;
  private mediaMaskCanvas: HTMLCanvasElement;
  private mediaMaskCtx: CanvasRenderingContext2D;
  private textMediaCanvas: HTMLCanvasElement;
  private textMediaCtx: CanvasRenderingContext2D;
  private frameScratchCanvas: HTMLCanvasElement;
  private frameScratchCtx: CanvasRenderingContext2D;
  private gl: WebGL2RenderingContext;
  private mainProg: WebGLProgram;
  private blurProg: WebGLProgram;
  private bgTex: WebGLTexture;
  private glassTextTex: WebGLTexture;
  private mediaMaskTex: WebGLTexture;

  // Ping-pong FBO targets for silky 3-level Gaussian Blur pyramid + soft glass text
  private fboHalfA!: FboTarget;
  private fboHalfB!: FboTarget;
  private fboQuarterA!: FboTarget;
  private fboQuarterB!: FboTarget;
  private fboEighthA!: FboTarget;
  private fboEighthB!: FboTarget;
  private fboTextA!: FboTarget;
  private fboTextB!: FboTarget;
  private fboBaseW = 0;
  private fboBaseH = 0;

  private imageCache = new Map<string, HTMLImageElement>();
  private videoCache = new Map<string, HTMLVideoElement>();
  private loc: Record<string, WebGLUniformLocation | null> = {};
  private blurLoc: Record<string, WebGLUniformLocation | null> = {};
  private lastBgCacheKey = '';
  private lastGlassTextCacheKey = '';
  private lastMediaMaskCacheKey = '';
  private blurPyramidValid = false;

  constructor() {
    this.glCanvas = document.createElement('canvas');
    this.bgCanvas = document.createElement('canvas');
    this.textMaskCanvas = document.createElement('canvas');
    this.mediaMaskCanvas = document.createElement('canvas');
    this.textMediaCanvas = document.createElement('canvas');
    this.frameScratchCanvas = document.createElement('canvas');

    const bgCtx = this.bgCanvas.getContext('2d');
    const textMaskCtx = this.textMaskCanvas.getContext('2d');
    const mediaMaskCtx = this.mediaMaskCanvas.getContext('2d');
    const textMediaCtx = this.textMediaCanvas.getContext('2d');
    const frameScratchCtx = this.frameScratchCanvas.getContext('2d');
    if (!bgCtx || !textMaskCtx || !mediaMaskCtx || !textMediaCtx || !frameScratchCtx) throw new Error('2D context unavailable');
    this.bgCtx = bgCtx;
    this.textMaskCtx = textMaskCtx;
    this.mediaMaskCtx = mediaMaskCtx;
    this.textMediaCtx = textMediaCtx;
    this.frameScratchCtx = frameScratchCtx;

    const gl = this.glCanvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 unavailable in this browser');
    this.gl = gl;

    // Detect & log WebGL renderer (including SwiftShader / software fallback detection)
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = String(
      (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || 'Unknown WebGL2'
    );
    const vendorStr = String(
      (dbg ? gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)) || 'Unknown'
    );
    const isSoftware = /swiftshader|llvmpipe|softpipe|microsoft basic render|software|mesa offscreen/i.test(rendererStr);
    this.gpuInfo = { renderer: rendererStr, vendor: vendorStr, isSoftware };
    if (isSoftware) {
      console.warn(`[Liquid Studio] Software WebGL2 renderer detected: "${rendererStr}" (${vendorStr})`);
    } else {
      console.info(`[Liquid Studio] WebGL2 Renderer: "${rendererStr}" (${vendorStr})`);
    }

    this.mainProg = this.createProgram(VERTEX_SHADER, FRAGMENT_SHADER);
    this.blurProg = this.createProgram(VERTEX_SHADER, BLUR_FRAG_SHADER);

    this.bgTex = this.createLinearTex(gl.MIRRORED_REPEAT);
    this.glassTextTex = this.createLinearTex(gl.CLAMP_TO_EDGE);
    this.mediaMaskTex = this.createLinearTex(gl.CLAMP_TO_EDGE);
    const emptyPx = new Uint8Array([0, 0, 0, 0]);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, emptyPx);
    gl.bindTexture(gl.TEXTURE_2D, this.glassTextTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, emptyPx);
    gl.bindTexture(gl.TEXTURE_2D, this.mediaMaskTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, emptyPx);

    const names = [
      'uBgTex', 'uBlur1', 'uBlur2', 'uBlur3',
      'uGlassTextTex', 'uGlassTextSoftTex', 'uMaskMediaTex', 'uHasGlassText',
      'uCustomPolyCount', 'uCustomPolyPts',
      'uGlassTextMat0', 'uGlassTextMat1', 'uGlassTextColor', 'uGlassTextGlowColor',
      'uResolution', 'uTime', 'uPost', 'uPost2', 'uShapeCount',
      'uGeom0', 'uGeom1', 'uGeom2', 'uMat0', 'uMat1', 'uMat2',
      'uColor1', 'uColor2', 'uGlowColor', 'uStrokeColor',
    ];
    for (const n of names) {
      this.loc[n] = gl.getUniformLocation(this.mainProg, n);
    }
    this.blurLoc.uTex = gl.getUniformLocation(this.blurProg, 'uTex');
    this.blurLoc.uDir = gl.getUniformLocation(this.blurProg, 'uDir');
  }

  private createLinearTex(wrap: number): WebGLTexture {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return tex;
  }

  private makeFbo(w: number, h: number, wrap: number): FboTarget {
    const gl = this.gl;
    const tex = this.createLinearTex(wrap);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, w, h };
  }

  private deleteFbo(t?: FboTarget) {
    if (!t) return;
    this.gl.deleteFramebuffer(t.fbo);
    this.gl.deleteTexture(t.tex);
  }

  private ensureFbos(w: number, h: number) {
    if (this.fboBaseW === w && this.fboBaseH === h) return;
    this.deleteFbo(this.fboHalfA);
    this.deleteFbo(this.fboHalfB);
    this.deleteFbo(this.fboQuarterA);
    this.deleteFbo(this.fboQuarterB);
    this.deleteFbo(this.fboEighthA);
    this.deleteFbo(this.fboEighthB);
    this.deleteFbo(this.fboTextA);
    this.deleteFbo(this.fboTextB);

    const gl = this.gl;
    const hw = Math.max(32, Math.round(w / 2));
    const hh = Math.max(32, Math.round(h / 2));
    const qw = Math.max(16, Math.round(w / 4));
    const qh = Math.max(16, Math.round(h / 4));
    const ew = Math.max(12, Math.round(w / 8));
    const eh = Math.max(12, Math.round(h / 8));

    this.fboHalfA = this.makeFbo(hw, hh, gl.MIRRORED_REPEAT);
    this.fboHalfB = this.makeFbo(hw, hh, gl.MIRRORED_REPEAT);
    this.fboQuarterA = this.makeFbo(qw, qh, gl.MIRRORED_REPEAT);
    this.fboQuarterB = this.makeFbo(qw, qh, gl.MIRRORED_REPEAT);
    this.fboEighthA = this.makeFbo(ew, eh, gl.MIRRORED_REPEAT);
    this.fboEighthB = this.makeFbo(ew, eh, gl.MIRRORED_REPEAT);
    this.fboTextA = this.makeFbo(hw, hh, gl.CLAMP_TO_EDGE);
    this.fboTextB = this.makeFbo(hw, hh, gl.CLAMP_TO_EDGE);

    this.fboBaseW = w;
    this.fboBaseH = h;
    this.lastBgCacheKey = '';
    this.lastGlassTextCacheKey = '';
    this.lastMediaMaskCacheKey = '';
    this.blurPyramidValid = false;
  }

  private runBlurPass(srcTex: WebGLTexture, dst: FboTarget, dirX: number, dirY: number) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.viewport(0, 0, dst.w, dst.h);
    gl.useProgram(this.blurProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(this.blurLoc.uTex, 0);
    gl.uniform2f(this.blurLoc.uDir, dirX / dst.w, dirY / dst.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private buildBlurPyramid() {
    // Flip Y when reading uBgTex (uploaded with top-left canvas coords) into FBO space
    // Actually standard vUv reads upside-down relative to canvas, which we compensate via 1.0 - uv.y in main!
    // Level 1 (half res): H + V pass
    this.runBlurPass(this.bgTex, this.fboHalfA, 1.4, 0.0);
    this.runBlurPass(this.fboHalfA.tex, this.fboHalfB, 0.0, 1.4);

    // Level 2 (quarter res): H + V pass
    this.runBlurPass(this.fboHalfB.tex, this.fboQuarterA, 1.8, 0.0);
    this.runBlurPass(this.fboQuarterA.tex, this.fboQuarterB, 0.0, 1.8);

    // Level 3 (eighth res): H + V pass (2 iterations for ultra-creamy 50px blur)
    this.runBlurPass(this.fboQuarterB.tex, this.fboEighthA, 2.0, 0.0);
    this.runBlurPass(this.fboEighthA.tex, this.fboEighthB, 0.0, 2.0);
    this.runBlurPass(this.fboEighthB.tex, this.fboEighthA, 1.8, 0.0);
    this.runBlurPass(this.fboEighthA.tex, this.fboEighthB, 0.0, 1.8);
  }

  private compileShader(type: number, src: string): WebGLShader {
    const shader = this.gl.createShader(type)!;
    this.gl.shaderSource(shader, src);
    this.gl.compileShader(shader);
    if (!this.gl.getShaderParameter(shader, this.gl.COMPILE_STATUS)) {
      throw new Error(`Shader compile error: ${this.gl.getShaderInfoLog(shader)}`);
    }
    return shader;
  }

  private createProgram(vsSrc: string, fsSrc: string): WebGLProgram {
    const vs = this.compileShader(this.gl.VERTEX_SHADER, vsSrc);
    const fs = this.compileShader(this.gl.FRAGMENT_SHADER, fsSrc);
    const prog = this.gl.createProgram()!;
    this.gl.attachShader(prog, vs);
    this.gl.attachShader(prog, fs);
    this.gl.linkProgram(prog);
    if (!this.gl.getProgramParameter(prog, this.gl.LINK_STATUS)) {
      throw new Error(`Program link error: ${this.gl.getProgramInfoLog(prog)}`);
    }
    this.gl.deleteShader(vs);
    this.gl.deleteShader(fs);
    return prog;
  }

  private getImage(src: string): HTMLImageElement | null {
    const cached = this.imageCache.get(src);
    if (cached) return cached.complete && cached.naturalWidth > 0 ? cached : null;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = src;
    this.imageCache.set(src, img);
    return null;
  }

  private getVideo(src: string, targetTime: number, loop = true): HTMLVideoElement | null {
    let vid = this.videoCache.get(src);
    if (!vid) {
      vid = document.createElement('video');
      vid.src = src;
      vid.crossOrigin = 'anonymous';
      vid.muted = true;
      vid.playsInline = true;
      vid.loop = loop;
      vid.preload = 'auto';
      vid.load();
      this.videoCache.set(src, vid);
      return null;
    }
    if (vid.readyState < 2) return null;
    const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 10;
    const desired = loop ? ((targetTime % dur) + dur) % dur : Math.max(0, Math.min(dur - 0.02, targetTime));
    if (Math.abs(vid.currentTime - desired) > 0.08 && !vid.seeking) {
      try {
        vid.currentTime = desired;
      } catch {
        // ignore seek race
      }
    }
    return vid;
  }

  public async seekVideosExact(scene: SceneState, time: number): Promise<void> {
    const tasks: Promise<void>[] = [];
    const syncOne = (src: string, targetT: number, loop: boolean) => {
      const vid = this.getVideo(src, targetT, loop);
      if (!vid || vid.readyState < 2) return;
      const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 10;
      const desired = loop ? ((targetT % dur) + dur) % dur : Math.max(0, Math.min(dur - 0.02, targetT));
      if (Math.abs(vid.currentTime - desired) < 0.02) return;
      tasks.push(
        new Promise<void>((resolve) => {
          const done = () => {
            vid.removeEventListener('seeked', done);
            resolve();
          };
          vid.addEventListener('seeked', done, { once: true });
          vid.currentTime = desired;
          setTimeout(done, 180);
        })
      );
    };

    if (scene.background.kind === 'video' && scene.background.videoSrc) {
      syncOne(scene.background.videoSrc, time, true);
    }
    for (const l of scene.layers) {
      if (l.type === 'video' && l.visible) {
        syncOne(l.src, l.trimStart + time * l.playbackRate, l.loop);
      } else if (
        (l.type === 'shape' || l.type === 'text') &&
        l.visible &&
        l.material === 'media-mask' &&
        l.maskMediaType === 'video' &&
        l.maskMediaSrc
      ) {
        syncOne(l.maskMediaSrc, time, true);
      }
    }
    if (tasks.length) await Promise.all(tasks);
  }

  private drawBackground(
    ctx: CanvasRenderingContext2D,
    scene: SceneState,
    w: number,
    h: number,
    time: number
  ) {
    const bg = scene.background;
    const t = bg.animated ? time * (bg.speed ?? 1) : 0;
    ctx.save();
    ctx.clearRect(0, 0, w, h);

    if (bg.kind === 'solid') {
      ctx.fillStyle = bg.color1;
      ctx.fillRect(0, 0, w, h);
    } else if (bg.kind === 'linear') {
      const rad = ((bg.angle + t * 24) * Math.PI) / 180;
      const cx = w * 0.5;
      const cy = h * 0.5;
      const len = Math.hypot(w, h) * 0.5;
      const grad = ctx.createLinearGradient(
        cx - Math.cos(rad) * len,
        cy - Math.sin(rad) * len,
        cx + Math.cos(rad) * len,
        cy + Math.sin(rad) * len
      );
      grad.addColorStop(0, bg.color1);
      grad.addColorStop(0.5, bg.color2);
      grad.addColorStop(1, bg.color3);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else if (bg.kind === 'radial') {
      const ox = Math.sin(t * 0.9) * w * 0.08;
      const oy = Math.cos(t * 0.7) * h * 0.08;
      const grad = ctx.createRadialGradient(w * 0.5 + ox, h * 0.5 + oy, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
      grad.addColorStop(0, bg.color2);
      grad.addColorStop(0.55, bg.color3);
      grad.addColorStop(1, bg.color1);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else if (bg.kind === 'aurora') {
      ctx.fillStyle = bg.color1;
      ctx.fillRect(0, 0, w, h);
      for (let k = 0; k < 4; k++) {
        const yBase = h * (0.25 + k * 0.16) + Math.sin(t * 0.8 + k * 1.4) * h * 0.08;
        const g = ctx.createLinearGradient(0, yBase - h * 0.28, w, yBase + h * 0.28);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(0.35, k % 2 === 0 ? bg.color2 : bg.color3);
        g.addColorStop(0.65, k % 2 === 0 ? bg.color3 : bg.color2);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = 0.52;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += Math.max(24, w / 32)) {
          const wave = Math.sin((x / w) * 4.5 + t * (1.0 + k * 0.2) + k * 1.7) * h * 0.11;
          ctx.lineTo(x, yBase + wave);
        }
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else if (bg.kind === 'plasma') {
      ctx.fillStyle = bg.color1;
      ctx.fillRect(0, 0, w, h);
      const count = 6;
      for (let i = 0; i < count; i++) {
        const bx = w * (0.5 + 0.36 * Math.sin(t * 0.65 + i * 1.3));
        const by = h * (0.5 + 0.36 * Math.cos(t * 0.52 + i * 1.9));
        const br = Math.max(w, h) * (0.34 + 0.1 * Math.sin(t + i));
        const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        g.addColorStop(0, i % 2 === 0 ? bg.color2 : bg.color3);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.globalCompositeOperation = 'source-over';
    } else if (bg.kind === 'cyber-grid') {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, bg.color1);
      grad.addColorStop(0.55, bg.color3);
      grad.addColorStop(1, bg.color1);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Perspective neon horizon grid
      const horizon = h * 0.48;
      ctx.strokeStyle = bg.color2;
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = 0.55;
      ctx.beginPath();
      // Horizontal moving lines
      for (let i = 1; i <= 14; i++) {
        const f = ((i + (t * 2.2) % 1) / 14);
        const y = horizon + f * f * (h - horizon);
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      // Radiating vertical perspective lines
      for (let i = -10; i <= 10; i++) {
        ctx.moveTo(w * 0.5 + i * (w * 0.04), horizon);
        ctx.lineTo(w * 0.5 + i * (w * 0.22), h);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (bg.kind === 'dots') {
      ctx.fillStyle = bg.color1;
      ctx.fillRect(0, 0, w, h);
      const radG = ctx.createRadialGradient(w * 0.5, h * 0.45, 0, w * 0.5, h * 0.5, Math.max(w, h) * 0.65);
      radG.addColorStop(0, bg.color2);
      radG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = radG;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 0.45;
      ctx.fillStyle = bg.color3;
      const step = Math.round(Math.min(w, h) / 22);
      for (let y = step / 2; y < h; y += step) {
        for (let x = step / 2; x < w; x += step) {
          const pulse = 2.2 + 1.1 * Math.sin((x + y) * 0.012 + t * 2.4);
          ctx.beginPath();
          ctx.arc(x, y, pulse, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    } else if (bg.kind === 'image' && bg.imageSrc) {
      ctx.fillStyle = bg.color1;
      ctx.fillRect(0, 0, w, h);
      const img = this.getImage(bg.imageSrc);
      if (img) {
        const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        ctx.drawImage(img, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
      }
    } else if (bg.kind === 'video' && bg.videoSrc) {
      ctx.fillStyle = bg.color1;
      ctx.fillRect(0, 0, w, h);
      const vid = this.getVideo(bg.videoSrc, time, true);
      if (vid && vid.videoWidth > 0) {
        const scale = Math.max(w / vid.videoWidth, h / vid.videoHeight);
        const dw = vid.videoWidth * scale;
        const dh = vid.videoHeight * scale;
        ctx.drawImage(vid, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
      }
    } else {
      // Animated artistic mesh gradient
      ctx.fillStyle = bg.color1;
      ctx.fillRect(0, 0, w, h);
      const blobs: Array<[number, number, number, string]> = [
        [w * (0.22 + 0.08 * Math.sin(t * 0.8)), h * (0.28 + 0.07 * Math.cos(t * 0.7)), Math.max(w, h) * 0.56, bg.color2],
        [w * (0.78 + 0.08 * Math.cos(t * 0.9)), h * (0.72 + 0.07 * Math.sin(t * 0.6)), Math.max(w, h) * 0.58, bg.color3],
        [w * (0.72 - 0.06 * Math.sin(t * 0.7)), h * (0.22 + 0.08 * Math.cos(t * 0.8)), Math.max(w, h) * 0.42, bg.color2],
        [w * (0.26 + 0.07 * Math.cos(t * 0.6)), h * (0.80 - 0.06 * Math.sin(t * 0.9)), Math.max(w, h) * 0.45, bg.color3],
      ];
      for (const [bx, by, br, color] of blobs) {
        const g = ctx.createRadialGradient(bx, by, 0, bx, by, br);
        g.addColorStop(0, color);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
    }

    if (bg.showGrid && bg.gridOpacity > 0) {
      const step = Math.round(Math.min(w, h) / 14);
      ctx.strokeStyle = `rgba(255,255,255,${bg.gridOpacity})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = step; x < w; x += step) {
        ctx.moveTo(x + 0.5, 0);
        ctx.lineTo(x + 0.5, h);
      }
      for (let y = step; y < h; y += step) {
        ctx.moveTo(0, y + 0.5);
        ctx.lineTo(w, y + 0.5);
      }
      ctx.stroke();
    }

    ctx.restore();
  }

  private draw2DLayer(
    ctx: CanvasRenderingContext2D,
    layer: TextLayer | SvgLayer | ImageLayer | VideoLayer,
    w: number,
    h: number,
    time: number,
    asWhiteMask = false
  ) {
    if (!layer.visible || layer.opacity <= 0.001) return;
    const { cx, cy } = getLayerCenterPx(layer, w, h);

    ctx.save();
    // Always preserve each layer's own opacity in mask so multiple glass texts/SVGs never blank each other out!
    ctx.globalAlpha = layer.opacity;
    ctx.translate(cx, cy);
    ctx.rotate((layer.rotation * Math.PI) / 180);

    // 3D Tilt projection on 2D layers (Text / SVG / Image / Video)
    const tx = ((layer.tiltX ?? 0) * Math.PI) / 180;
    const ty = ((layer.tiltY ?? 0) * Math.PI) / 180;
    if (Math.abs(tx) > 0.002 || Math.abs(ty) > 0.002) {
      ctx.transform(
        Math.max(0.25, Math.cos(ty)),
        Math.sin(ty) * 0.14,
        Math.sin(tx) * 0.14,
        Math.max(0.25, Math.cos(tx)),
        0,
        0
      );
    }

    if (!asWhiteMask && layer.blur > 0.2) {
      ctx.filter = `blur(${layer.blur}px)`;
    }

    if (layer.type === 'text') {
      const fontStr = `${layer.fontWeight} ${layer.fontSize}px "${layer.fontFamily}", Inter, sans-serif`;
      const lines = layer.text.split('\n');
      const lineH = layer.fontSize * 1.12;
      const startY = -((lines.length - 1) * lineH) * 0.5;

      if (!asWhiteMask && layer.material === 'media-mask') {
        // Text Clipping Mask: Photo or Video playing inside the letters!
        ctx.font = fontStr;
        let maxLineW = 0;
        for (const ln of lines) {
          const m = ctx.measureText(ln).width + Math.abs(layer.letterSpacing) * ln.length;
          if (m > maxLineW) maxLineW = m;
        }
        const pad = Math.max(24, Math.ceil(layer.fontSize * 0.25));
        const tw = Math.min(4096, Math.max(128, Math.ceil(Math.max(layer.width, maxLineW) + pad * 2)));
        const th = Math.min(4096, Math.max(128, Math.ceil(Math.max(layer.height, lines.length * lineH) + pad * 2)));

        if (this.textMediaCanvas.width !== tw || this.textMediaCanvas.height !== th) {
          this.textMediaCanvas.width = tw;
          this.textMediaCanvas.height = th;
        }
        const mctx = this.textMediaCtx;
        mctx.save();
        mctx.globalCompositeOperation = 'source-over';
        mctx.clearRect(0, 0, tw, th);
        mctx.font = fontStr;
        mctx.fillStyle = '#ffffff';
        mctx.textAlign = layer.align;
        mctx.textBaseline = 'middle';
        const anchorX = layer.align === 'left' ? pad : layer.align === 'right' ? tw - pad : tw * 0.5;
        for (let i = 0; i < lines.length; i++) {
          if (layer.letterSpacing !== 0 && 'letterSpacing' in mctx) {
            (mctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${layer.letterSpacing}px`;
          }
          mctx.fillText(lines[i], anchorX, th * 0.5 + startY + i * lineH);
        }

        mctx.globalCompositeOperation = 'source-in';
        let drewMedia = false;
        if (layer.maskMediaSrc) {
          if (layer.maskMediaType === 'video') {
            const vid = this.getVideo(layer.maskMediaSrc, time, true);
            if (vid && vid.videoWidth > 0) {
              const sc = Math.max(tw / vid.videoWidth, th / vid.videoHeight);
              const dw = vid.videoWidth * sc;
              const dh = vid.videoHeight * sc;
              mctx.drawImage(vid, (tw - dw) * 0.5, (th - dh) * 0.5, dw, dh);
              drewMedia = true;
            }
          } else {
            const img = this.getImage(layer.maskMediaSrc);
            if (img && img.naturalWidth > 0) {
              const sc = Math.max(tw / img.naturalWidth, th / img.naturalHeight);
              const dw = img.naturalWidth * sc;
              const dh = img.naturalHeight * sc;
              mctx.drawImage(img, (tw - dw) * 0.5, (th - dh) * 0.5, dw, dh);
              drewMedia = true;
            }
          }
        }
        if (!drewMedia) {
          const grad = mctx.createLinearGradient(0, 0, tw, th);
          grad.addColorStop(0, '#38bdf8');
          grad.addColorStop(0.5, '#818cf8');
          grad.addColorStop(1, '#ec4899');
          mctx.fillStyle = grad;
          mctx.fillRect(0, 0, tw, th);
        }
        mctx.restore();

        if (layer.glow > 0.5) {
          ctx.shadowColor = layer.glowColor;
          ctx.shadowBlur = layer.glow;
        }
        const offsetX = layer.align === 'left' ? -pad : layer.align === 'right' ? -(tw - pad) : -tw * 0.5;
        ctx.drawImage(this.textMediaCanvas, offsetX, -th * 0.5, tw, th);
      } else {
        ctx.font = fontStr;
        ctx.fillStyle = asWhiteMask ? '#ffffff' : layer.color;
        ctx.textAlign = layer.align;
        ctx.textBaseline = 'middle';
        if (!asWhiteMask && layer.glow > 0.5) {
          ctx.shadowColor = layer.glowColor;
          ctx.shadowBlur = layer.glow;
        }
        for (let i = 0; i < lines.length; i++) {
          if (layer.letterSpacing !== 0 && 'letterSpacing' in ctx) {
            (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${layer.letterSpacing}px`;
          }
          ctx.fillText(lines[i], 0, startY + i * lineH);
        }
      }
    } else if (layer.type === 'svg') {
      const img = this.getImage(layer.svgDataUrl);
      if (img) {
        if (!asWhiteMask && layer.glow > 0.5) {
          ctx.shadowColor = layer.glowColor;
          ctx.shadowBlur = layer.glow;
        }
        ctx.drawImage(img, -layer.width * 0.5, -layer.height * 0.5, layer.width, layer.height);
      }
    } else if (layer.type === 'image') {
      const img = this.getImage(layer.src);
      if (img) {
        const hw = layer.width * 0.5;
        const hh = layer.height * 0.5;
        const r = Math.min(layer.cornerRadius, hw, hh);
        ctx.beginPath();
        ctx.roundRect(-hw, -hh, layer.width, layer.height, r);
        ctx.clip();
        ctx.drawImage(img, -hw, -hh, layer.width, layer.height);
      }
    } else if (layer.type === 'video') {
      const vid = this.getVideo(layer.src, layer.trimStart + time * layer.playbackRate, layer.loop);
      if (vid && vid.videoWidth > 0) {
        const hw = layer.width * 0.5;
        const hh = layer.height * 0.5;
        const r = Math.min(layer.cornerRadius, hw, hh);
        ctx.beginPath();
        ctx.roundRect(-hw, -hh, layer.width, layer.height, r);
        ctx.clip();
        const scale = Math.max(layer.width / vid.videoWidth, layer.height / vid.videoHeight);
        const dw = vid.videoWidth * scale;
        const dh = vid.videoHeight * scale;
        ctx.drawImage(vid, -dw * 0.5, -dh * 0.5, dw, dh);
      }
    }

    ctx.restore();
  }

  private renderSingleFrame(
    destCanvas: HTMLCanvasElement,
    scene: SceneState,
    time: number,
    renderScale: number,
    overrides?: Record<string, InteractiveRuntimeOverride>,
    audioEnergy = 0
  ) {
    const w = Math.max(64, Math.round(scene.width * renderScale));
    const h = Math.max(64, Math.round(scene.height * renderScale));

    if (this.bgCanvas.width !== w || this.bgCanvas.height !== h) {
      this.bgCanvas.width = w;
      this.bgCanvas.height = h;
      this.textMaskCanvas.width = w;
      this.textMaskCanvas.height = h;
      this.mediaMaskCanvas.width = w;
      this.mediaMaskCanvas.height = h;
      this.glCanvas.width = w;
      this.glCanvas.height = h;
    }
    if (destCanvas.width !== w || destCanvas.height !== h) {
      destCanvas.width = w;
      destCanvas.height = h;
    }

    this.ensureFbos(w, h);

    const evaluatedLayers: Layer[] = evaluateSceneLayers(scene, time, overrides, audioEnergy);

    const shapes = evaluatedLayers
      .filter((l): l is ShapeLayer => l.type === 'shape' && l.visible && l.opacity > 0.001)
      .slice(0, MAX_SHAPES);

    const glassTexts = evaluatedLayers.filter(
      (l): l is TextLayer | SvgLayer =>
        (l.type === 'text' || l.type === 'svg') &&
        l.visible &&
        (l.material === 'liquid-glass' || l.material === 'frosted') &&
        l.opacity > 0.001
    );
    const hasGlassText = glassTexts.length > 0;
    const needsBlurPyramid =
      hasGlassText || shapes.some((s) => s.material === 'liquid-glass' || s.material === 'frosted');

    // Pass 0: Cached Background + below-glass 2D layers (rebuilt only when changed!)
    const belowLayers = evaluatedLayers.filter(
      (l): l is TextLayer | SvgLayer | ImageLayer | VideoLayer =>
        l.visible &&
        l.opacity > 0.001 &&
        (((l.type === 'text' || l.type === 'svg') &&
          (l.material === 'solid' || l.material === 'media-mask') &&
          l.layerOrder === 'below') ||
          ((l.type === 'image' || l.type === 'video') && l.layerOrder === 'below'))
    );
    const bg = scene.background;
    const bgIsDynamic =
      bg.kind === 'video' ||
      (bg.animated && bg.kind !== 'solid' && bg.kind !== 'image') ||
      belowLayers.some(
        (l) => l.type === 'video' || (l.type === 'text' && l.material === 'media-mask' && l.maskMediaType === 'video')
      ) ||
      (bg.kind === 'image' && !!bg.imageSrc && !this.getImage(bg.imageSrc)) ||
      belowLayers.some(
        (l) =>
          (l.type === 'image' && !this.getImage(l.src)) ||
          (l.type === 'svg' && !this.getImage(l.svgDataUrl)) ||
          (l.type === 'text' && l.material === 'media-mask' && !!l.maskMediaSrc && !this.getImage(l.maskMediaSrc))
      );

    let bgCacheKey = '';
    if (!bgIsDynamic) {
      bgCacheKey = `${w}x${h}|${bg.kind}|${bg.color1}|${bg.color2}|${bg.color3}|${bg.angle}|${bg.showGrid}|${bg.gridOpacity}|${bg.imageSrc ?? ''}|`;
      for (const l of belowLayers) {
        bgCacheKey += `${l.id}:${l.x.toFixed(4)},${l.y.toFixed(4)},${l.width.toFixed(1)},${l.height.toFixed(1)},${l.rotation.toFixed(2)},${l.opacity.toFixed(3)},${l.type === 'text' ? `${l.text}|${l.fontSize}|${l.color}|${l.blur}|${l.glow}|${l.fontFamily}` : l.type === 'image' ? `${l.src}|${l.cornerRadius}|${l.blur}` : l.type === 'svg' ? `${l.svgDataUrl}|${l.color}|${l.blur}` : ''};`;
      }
    }

    const gl = this.gl;
    const bgDirty = bgIsDynamic || bgCacheKey !== this.lastBgCacheKey;
    if (bgDirty) {
      this.bgCtx.save();
      this.bgCtx.scale(renderScale, renderScale);
      this.drawBackground(this.bgCtx, scene, scene.width, scene.height, time);
      for (const layer of belowLayers) {
        this.draw2DLayer(this.bgCtx, layer, scene.width, scene.height, time);
      }
      this.bgCtx.restore();

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.bgCanvas);
      this.lastBgCacheKey = bgCacheKey;
      this.blurPyramidValid = false;
    }

    // Pass 0.5: Build silky 3-level Gaussian Blur pyramid ONCE per scene change (not per shape!)
    if (needsBlurPyramid && !this.blurPyramidValid) {
      this.buildBlurPyramid();
      this.blurPyramidValid = true;
    }

    // Pass 0.65: Media Clipping Mask Texture (cached for static image masks!)
    const maskShape = evaluatedLayers.find(
      (l): l is ShapeLayer => l.type === 'shape' && l.visible && l.material === 'media-mask' && !!l.maskMediaSrc
    );
    if (maskShape && maskShape.maskMediaSrc) {
      const isVidMask = maskShape.maskMediaType === 'video';
      const imgReady = !isVidMask ? this.getImage(maskShape.maskMediaSrc) : null;
      const maskKey = !isVidMask && imgReady ? `${w}x${h}|${maskShape.maskMediaSrc}` : '';
      if (isVidMask || !maskKey || maskKey !== this.lastMediaMaskCacheKey) {
        this.mediaMaskCtx.fillStyle = '#0f1117';
        this.mediaMaskCtx.fillRect(0, 0, w, h);
        if (isVidMask) {
          const vid = this.getVideo(maskShape.maskMediaSrc, time, true);
          if (vid && vid.videoWidth > 0) {
            const sc = Math.max(w / vid.videoWidth, h / vid.videoHeight);
            const dw = vid.videoWidth * sc;
            const dh = vid.videoHeight * sc;
            this.mediaMaskCtx.drawImage(vid, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
          }
        } else if (imgReady) {
          const sc = Math.max(w / imgReady.naturalWidth, h / imgReady.naturalHeight);
          const dw = imgReady.naturalWidth * sc;
          const dh = imgReady.naturalHeight * sc;
          this.mediaMaskCtx.drawImage(imgReady, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
        }
        gl.activeTexture(gl.TEXTURE6);
        gl.bindTexture(gl.TEXTURE_2D, this.mediaMaskTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.mediaMaskCanvas);
        this.lastMediaMaskCacheKey = maskKey;
      }
    }

    // Pass 0.75: Cached Liquid-Glass / Frosted Text & SVG mask + soft map
    if (hasGlassText) {
      const svgPending = glassTexts.some((gt) => gt.type === 'svg' && !this.getImage(gt.svgDataUrl));
      let gtKey = '';
      if (!svgPending) {
        gtKey = `${w}x${h}|`;
        for (const gt of glassTexts) {
          gtKey += `${gt.id}:${gt.x.toFixed(4)},${gt.y.toFixed(4)},${gt.width.toFixed(1)},${gt.height.toFixed(1)},${gt.rotation.toFixed(2)},${gt.opacity.toFixed(3)},${gt.type === 'text' ? `${gt.text}|${gt.fontSize}|${gt.fontFamily}|${gt.letterSpacing}` : gt.svgDataUrl};`;
        }
      }
      if (svgPending || gtKey !== this.lastGlassTextCacheKey) {
        this.textMaskCtx.clearRect(0, 0, w, h);
        this.textMaskCtx.save();
        this.textMaskCtx.scale(renderScale, renderScale);
        for (const gt of glassTexts) {
          this.draw2DLayer(this.textMaskCtx, gt, scene.width, scene.height, time, true);
        }
        this.textMaskCtx.restore();

        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, this.glassTextTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.textMaskCanvas);

        this.runBlurPass(this.glassTextTex, this.fboTextA, 1.8, 0.0);
        this.runBlurPass(this.fboTextA.tex, this.fboTextB, 0.0, 1.8);
        this.lastGlassTextCacheKey = gtKey;
      }
    }

    // Pass 1: Main WebGL2 SDF + Metaballs + Liquid Glass + Glass Text + Media Mask
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.mainProg);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.bgTex);
    gl.uniform1i(this.loc.uBgTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.fboHalfB.tex);
    gl.uniform1i(this.loc.uBlur1, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.fboQuarterB.tex);
    gl.uniform1i(this.loc.uBlur2, 2);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this.fboEighthB.tex);
    gl.uniform1i(this.loc.uBlur3, 3);

    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.glassTextTex);
    gl.uniform1i(this.loc.uGlassTextTex, 4);

    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.fboTextB.tex);
    gl.uniform1i(this.loc.uGlassTextSoftTex, 5);

    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, this.mediaMaskTex);
    gl.uniform1i(this.loc.uMaskMediaTex, 6);

    // Custom polygon vertices uniform (from first visible custom-poly shape)
    const customPolyShape = evaluatedLayers.find(
      (l): l is ShapeLayer => l.type === 'shape' && l.visible && l.shapeKind === 'custom-poly'
    );
    const pts = customPolyShape?.customPoints?.length
      ? customPolyShape.customPoints.slice(0, 8)
      : [[-0.8, -0.7], [0.85, -0.55], [0.7, 0.8], [-0.75, 0.65]];
    const flatPts = new Float32Array(16);
    for (let pi = 0; pi < pts.length; pi++) {
      flatPts[pi * 2] = pts[pi][0];
      flatPts[pi * 2 + 1] = pts[pi][1];
    }
    gl.uniform1i(this.loc.uCustomPolyCount, pts.length);
    gl.uniform2fv(this.loc.uCustomPolyPts, flatPts);

    gl.uniform1i(this.loc.uHasGlassText, hasGlassText ? 1 : 0);
    if (hasGlassText) {
      const gt = glassTexts[glassTexts.length - 1];
      gl.uniform4f(
        this.loc.uGlassTextMat0,
        gt.material === 'liquid-glass' ? 0 : 1,
        gt.blur * renderScale,
        gt.refraction * renderScale,
        gt.chromatic * renderScale
      );
      gl.uniform4f(
        this.loc.uGlassTextMat1,
        gt.specular,
        gt.tintOpacity,
        gt.glow * renderScale,
        1.0
      );
      const tc = hexToRgb(gt.color);
      const tgc = hexToRgb(gt.glowColor);
      gl.uniform4f(this.loc.uGlassTextColor, tc[0], tc[1], tc[2], 1);
      gl.uniform4f(this.loc.uGlassTextGlowColor, tgc[0], tgc[1], tgc[2], 1);
    }

    gl.uniform2f(this.loc.uResolution, w, h);
    gl.uniform1f(this.loc.uTime, time);
    gl.uniform3f(this.loc.uPost, scene.post.grain, scene.post.vignette, scene.post.chromatic);
    gl.uniform3f(this.loc.uPost2, scene.post.ripple ?? 0, scene.post.wave ?? 0, scene.post.bloom ?? 0);

    gl.uniform1i(this.loc.uShapeCount, shapes.length);

    const geom0 = new Float32Array(MAX_SHAPES * 4);
    const geom1 = new Float32Array(MAX_SHAPES * 4);
    const geom2 = new Float32Array(MAX_SHAPES * 4);
    const mat0 = new Float32Array(MAX_SHAPES * 4);
    const mat1 = new Float32Array(MAX_SHAPES * 4);
    const mat2 = new Float32Array(MAX_SHAPES * 4);
    const color1 = new Float32Array(MAX_SHAPES * 4);
    const color2 = new Float32Array(MAX_SHAPES * 4);
    const glowColor = new Float32Array(MAX_SHAPES * 4);
    const strokeColor = new Float32Array(MAX_SHAPES * 4);

    for (let i = 0; i < shapes.length; i++) {
      const s = shapes[i];
      const o = i * 4;
      const { cx, cy } = getLayerCenterPx(s, scene.width, scene.height);
      geom0[o] = cx * renderScale;
      geom0[o + 1] = cy * renderScale;
      geom0[o + 2] = s.width * 0.5 * renderScale;
      geom0[o + 3] = s.height * 0.5 * renderScale;

      geom1[o] = (s.rotation * Math.PI) / 180;
      geom1[o + 1] = s.cornerRadius * renderScale;
      geom1[o + 2] = shapeKindToInt(s.shapeKind);
      geom1[o + 3] = s.sides;

      geom2[o] = s.innerRatio;
      geom2[o + 1] = s.mergeGroup;
      geom2[o + 2] = s.mergeStrength * renderScale;
      geom2[o + 3] = s.opacity;

      mat0[o] = materialKindToInt(s.material);
      mat0[o + 1] = s.blur * renderScale;
      mat0[o + 2] = s.refraction * renderScale;
      mat0[o + 3] = s.chromatic * renderScale;

      mat1[o] = s.thickness * renderScale;
      mat1[o + 1] = s.specular;
      mat1[o + 2] = s.tintOpacity;
      mat1[o + 3] = (s.gradientAngle * Math.PI) / 180;

      mat2[o] = s.glow * renderScale;
      mat2[o + 1] = s.strokeWidth * renderScale;
      mat2[o + 2] = ((s.tiltX ?? 0) * Math.PI) / 180;
      mat2[o + 3] = ((s.tiltY ?? 0) * Math.PI) / 180;

      const c1 = hexToRgb(s.color1);
      const c2 = hexToRgb(s.color2);
      const gc = hexToRgb(s.glowColor);
      const sc = hexToRgb(s.strokeColor);
      color1.set([c1[0], c1[1], c1[2], 1], o);
      color2.set([c2[0], c2[1], c2[2], 1], o);
      glowColor.set([gc[0], gc[1], gc[2], 1], o);
      strokeColor.set([sc[0], sc[1], sc[2], 1], o);
    }

    gl.uniform4fv(this.loc.uGeom0, geom0);
    gl.uniform4fv(this.loc.uGeom1, geom1);
    gl.uniform4fv(this.loc.uGeom2, geom2);
    gl.uniform4fv(this.loc.uMat0, mat0);
    gl.uniform4fv(this.loc.uMat1, mat1);
    gl.uniform4fv(this.loc.uMat2, mat2);
    gl.uniform4fv(this.loc.uColor1, color1);
    gl.uniform4fv(this.loc.uColor2, color2);
    gl.uniform4fv(this.loc.uGlowColor, glowColor);
    gl.uniform4fv(this.loc.uStrokeColor, strokeColor);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Composite WebGL + above-glass 2D layers with Scene Camera transform (Zoom / Pan / Rotate / Shake!)
    const outCtx = destCanvas.getContext('2d');
    if (!outCtx) return;

    const cam = scene.camera ?? { zoom: 1, x: 0, y: 0, rotation: 0, shake: 0, audioShake: 0 };
    const shakeAmp = (cam.shake / 100) * 18 + (cam.audioShake / 100) * audioEnergy * 42;
    const shakeX = shakeAmp > 0.05 ? Math.sin(time * 29.3) * Math.cos(time * 13.7) * shakeAmp * renderScale : 0;
    const shakeY = shakeAmp > 0.05 ? Math.cos(time * 23.1) * Math.sin(time * 17.9) * shakeAmp * renderScale : 0;
    const shakeRot = shakeAmp > 0.05 ? Math.sin(time * 19.4) * (shakeAmp * 0.04) : 0;
    const totalZoom = Math.max(0.25, (cam.zoom || 1) + (cam.audioShake / 100) * audioEnergy * 0.08);
    const camRotRad = (((cam.rotation || 0) + shakeRot) * Math.PI) / 180;

    outCtx.save();
    outCtx.fillStyle = scene.background.color1 || '#090a0f';
    outCtx.fillRect(0, 0, w, h);

    outCtx.translate(w * 0.5 + cam.x * w + shakeX, h * 0.5 + cam.y * h + shakeY);
    outCtx.rotate(camRotRad);
    outCtx.scale(totalZoom, totalZoom);
    outCtx.translate(-w * 0.5, -h * 0.5);

    outCtx.drawImage(this.glCanvas, 0, 0);

    outCtx.save();
    outCtx.scale(renderScale, renderScale);
    for (const layer of evaluatedLayers) {
      if ((layer.type === 'text' || layer.type === 'svg') && (layer.material === 'solid' || layer.material === 'media-mask') && layer.layerOrder === 'above') {
        this.draw2DLayer(outCtx, layer, scene.width, scene.height, time);
      } else if ((layer.type === 'image' || layer.type === 'video') && layer.layerOrder === 'above') {
        this.draw2DLayer(outCtx, layer, scene.width, scene.height, time);
      }
    }
    outCtx.restore();
    outCtx.restore();
  }

  public renderToCanvas(
    targetCanvas: HTMLCanvasElement,
    scene: SceneState,
    time: number,
    renderScale = 1,
    overrides?: Record<string, InteractiveRuntimeOverride>,
    audioEnergy = 0
  ) {
    const mb = scene.post?.motionBlur ?? 0;
    if (mb < 2) {
      this.renderSingleFrame(targetCanvas, scene, time, renderScale, overrides, audioEnergy);
      return;
    }

    // Sub-frame Motion Blur accumulation (4 temporal samples across shutter angle)
    const w = Math.max(64, Math.round(scene.width * renderScale));
    const h = Math.max(64, Math.round(scene.height * renderScale));
    if (targetCanvas.width !== w || targetCanvas.height !== h) {
      targetCanvas.width = w;
      targetCanvas.height = h;
    }
    const targetCtx = targetCanvas.getContext('2d');
    if (!targetCtx) return;

    const shutterSec = (mb / 100) * (1.2 / Math.max(24, scene.fps || 60));
    const samples = 4;
    for (let s = 0; s < samples; s++) {
      const sampleT = Math.max(0, time - ((samples - 1 - s) / samples) * shutterSec);
      this.renderSingleFrame(this.frameScratchCanvas, scene, sampleT, renderScale, overrides, audioEnergy);
      targetCtx.save();
      targetCtx.globalAlpha = s === 0 ? 1 : 1 / (s + 1);
      targetCtx.drawImage(this.frameScratchCanvas, 0, 0);
      targetCtx.restore();
    }
  }

  /**
   * Releases cached images, videos, and blob: URLs no longer referenced by any layer or background.
   */
  public pruneUnusedResources(scene: SceneState) {
    const activeUrls = new Set<string>();
    if (scene.background.imageSrc) activeUrls.add(scene.background.imageSrc);
    if (scene.background.videoSrc) activeUrls.add(scene.background.videoSrc);
    for (const l of scene.layers) {
      if (l.type === 'image' || l.type === 'video') activeUrls.add(l.src);
      else if (l.type === 'svg') activeUrls.add(l.svgDataUrl);
      else if ((l.type === 'shape' || l.type === 'text') && l.maskMediaSrc) activeUrls.add(l.maskMediaSrc);
    }

    for (const [url, vid] of this.videoCache.entries()) {
      if (!activeUrls.has(url)) {
        try {
          vid.pause();
          vid.removeAttribute('src');
          vid.load();
        } catch {
          // ignore
        }
        if (url.startsWith('blob:')) {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // ignore
          }
        }
        this.videoCache.delete(url);
      }
    }

    for (const [url, img] of this.imageCache.entries()) {
      if (!activeUrls.has(url)) {
        img.src = '';
        this.imageCache.delete(url);
      }
    }
  }

  /**
   * Releases temporary GPU textures/FBOs and stale media caches when switching or resetting scenes.
   */
  public resetSceneResources(scene: SceneState) {
    this.pruneUnusedResources(scene);
    const gl = this.gl;
    const emptyPx = new Uint8Array([0, 0, 0, 0]);
    gl.bindTexture(gl.TEXTURE_2D, this.glassTextTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, emptyPx);
    gl.bindTexture(gl.TEXTURE_2D, this.mediaMaskTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, emptyPx);
    this.lastBgCacheKey = '';
    this.lastGlassTextCacheKey = '';
    this.lastMediaMaskCacheKey = '';
    this.blurPyramidValid = false;
    // Force FBO reallocation on next frame if scene resolution changed
    if (this.fboBaseW !== scene.width || this.fboBaseH !== scene.height) {
      this.deleteFbo(this.fboHalfA);
      this.deleteFbo(this.fboHalfB);
      this.deleteFbo(this.fboQuarterA);
      this.deleteFbo(this.fboQuarterB);
      this.deleteFbo(this.fboEighthA);
      this.deleteFbo(this.fboEighthB);
      this.deleteFbo(this.fboTextA);
      this.deleteFbo(this.fboTextB);
      this.fboBaseW = 0;
      this.fboBaseH = 0;
    }
  }

  public dispose() {
    for (const [url, vid] of this.videoCache.entries()) {
      try {
        vid.pause();
        vid.removeAttribute('src');
        vid.load();
      } catch {
        // ignore
      }
      if (url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
    }
    this.videoCache.clear();
    for (const img of this.imageCache.values()) {
      img.src = '';
    }
    this.imageCache.clear();

    this.deleteFbo(this.fboHalfA);
    this.deleteFbo(this.fboHalfB);
    this.deleteFbo(this.fboQuarterA);
    this.deleteFbo(this.fboQuarterB);
    this.deleteFbo(this.fboEighthA);
    this.deleteFbo(this.fboEighthB);
    this.deleteFbo(this.fboTextA);
    this.deleteFbo(this.fboTextB);
    this.fboBaseW = 0;
    this.fboBaseH = 0;
    this.gl.deleteTexture(this.bgTex);
    this.gl.deleteTexture(this.glassTextTex);
    this.gl.deleteTexture(this.mediaMaskTex);
    this.gl.deleteProgram(this.mainProg);
    this.gl.deleteProgram(this.blurProg);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
