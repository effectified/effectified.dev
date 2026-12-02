// Shared pieces of the page's light: the frame every scene reads, where the photograph sits on the canvas, fog, dust,
// the light's white, and the step from scene light to what the display can show.
import { fbmSimplex3d, simplex3d } from "@vgpu/wgsl-std/noise/simplex";
import { hash2, hash3 } from "@vgpu/wgsl-std/hash";
import { linearToSrgb3, luminance, srgbToLinear3 } from "@vgpu/wgsl-std/color";

/** What a scene's shader gets each frame (src/light/light.ts writes it). */
export struct Frame {
  /** The canvas, in pixels. */
  resolution: vec2f,
  /** The photograph, in pixels. */
  image: vec2f,
  /** The photograph's CSS object-position, as fractions of the space it leaves. */
  align: vec2f,
  /** The pointer, in canvas uv. */
  pointer: vec2f,
  /** The last press on the scene: canvas uv, seconds since, and 1 once there was one. */
  press: vec4f,
  /** How much each element tied to the scene (a promise, a station) is hovered or focused, 0 to 1. */
  focus: array<vec4f, 2>,
  /** Seconds since the page's light started. */
  time: f32,
  /** The brightest value the display shows: 1 without HDR headroom. */
  headroom: f32,
  /** 0 to 1: how present the pointer is over the scene. */
  presence: f32,
  /** 0 to 1: the scene's entrance, from when its light came on. */
  intro: f32,
}

/** Where a canvas uv falls on the photograph, placed the way CSS `object-fit: cover` places it. */
export fn photoUv(uv: vec2f, frame: Frame) -> vec2f {
  let shown = frame.image * cover(frame);
  return (uv * frame.resolution - (frame.resolution - shown) * frame.align) / shown;
}

/** Canvas pixels per photograph pixel. */
fn cover(frame: Frame) -> f32 {
  return max(frame.resolution.x / frame.image.x, frame.resolution.y / frame.image.y);
}

/** One canvas pixel in square units. */
export fn pixelSize(frame: Frame) -> f32 {
  return 1.0 / (frame.image.y * cover(frame));
}

/** Photograph uv in square units, where the photograph is 1 high: distances measured in them are round. */
export fn square(p: vec2f, frame: Frame) -> vec2f {
  return vec2f(p.x * frame.image.x / frame.image.y, p.y);
}

/** `x` squared; `pow` is undefined for a negative base. */
export fn pow2(x: f32) -> f32 {
  return x * x;
}

/** 1 inside the rectangle from `low` to `high`, 0 outside, with edges `soft` wide. */
export fn rect(p: vec2f, low: vec2f, high: vec2f, soft: f32) -> f32 {
  let inside = smoothstep(low - soft, low + soft, p) * (1.0 - smoothstep(high - soft, high + soft, p));
  return inside.x * inside.y;
}

// Warm and cool white, as linear light.
const WARM = vec3f(1.0, 0.93, 0.84);
const COOL = vec3f(0.86, 0.93, 1.0);

/**
 * The light's colour: white, its temperature drifting between warm and cool once per unit of `t`. Light on the page
 * has no hue; colour marks meaning (an Effect concept, a state), never decoration.
 */
export fn whiteLight(t: f32) -> vec3f {
  return mix(WARM, COOL, 0.5 + 0.5 * sin(t * 6.2831853));
}

/** Fog density from 0 to 1 at a point in square units, drifting with `wind` (square units per second). */
export fn fog(q: vec2f, time: f32, wind: vec2f) -> f32 {
  let drift = vec3f(q * 1.4 + wind * time, time * 0.04);
  let warp = vec2f(simplex3d(drift), simplex3d(drift + vec3f(7.3, 2.1, 0.0)));
  let body = fbmSimplex3d(vec3f(q * 2.6 + warp * 0.6 + wind * time * 1.8, time * 0.07), 4, 2.03, 0.5);
  return smoothstep(-0.45, 0.6, body);
}

/**
 * Dust: a speck in about a quarter of the cells of a grid `cells` to the square unit, rising and wobbling, each one
 * `pixel` wide or so. Specks near `away` are pushed off by up to `push` cells. About 1 at a speck's centre.
 */
export fn dust(q: vec2f, cells: f32, time: f32, pixel: f32, away: vec2f, push: f32) -> f32 {
  let rise = vec2f(0.0, time * 0.011);
  let grid = (q + rise) * cells;
  let pointer = (away + rise) * cells;
  let base = floor(grid);
  var sum = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let cell = base + vec2f(f32(x), f32(y));
      let seed = hash3(vec3f(cell, cells));
      if (seed.z > 0.24) {
        continue;
      }
      let wobble = vec2f(sin(time * 0.31 + seed.x * 6.28), cos(time * 0.23 + seed.y * 6.28)) * 0.22;
      var center = cell + 0.5 + (seed.xy - 0.5) * 0.4 + wobble;
      let off = center - pointer;
      center += off / max(length(off), 0.001) * push * exp(-dot(off, off) * 0.3);
      let gap = length(grid - center) / cells;
      let size = pixel * (0.7 + 1.3 * seed.x);
      let twinkle = 0.55 + 0.45 * sin(time * (0.8 + 2.4 * seed.y) + seed.z * 60.0);
      sum += twinkle * exp(-gap * gap / (size * size));
    }
  }
  return sum;
}

/** The photograph's highlights lifted into the display's headroom: what the print shows as white was a light. */
export fn expand(color: vec3f, headroom: f32) -> vec3f {
  let lift = smoothstep(0.42, 1.0, luminance(color));
  return color * (1.0 + (headroom * 1.15 - 1.0) * lift * lift);
}

/**
 * Scene light as canvas pixels. Values up to the knee pass unchanged, so the photograph matches the <img> under the
 * canvas; above it a soft shoulder rolls off to the display's headroom. Encoded sRGB (extended past 1 for HDR) and
 * dithered, since fog in the dark is where 8 bits band.
 */
export fn present(color: vec3f, headroom: f32, pixel: vec2f) -> vec4f {
  let knee = min(1.0, 0.8 * headroom);
  let room = headroom - knee;
  let shaped = select(color, knee + room * (1.0 - exp(-(color - knee) / room)), color > vec3f(knee));
  let cell = floor(pixel);
  let dither = (hash2(cell).x + hash2(cell + 17.0).y - 1.0) / 255.0;
  return vec4f(linearToSrgb3(max(shaped, vec3f(0.0))) + dither, 1.0);
}
