// The contract's light. Six niches of white light, smoke rising from the light in their floors, coming on one after
// another as the promises do. While a promise is hovered, focused or being read (the pinned contract marks it), its
// niche brightens and takes the colour of the Effect concept the promise is about, and spills it onto the wall.
import { Frame, expand, photoUv, present, rect, square } from "./common.wgsl";
import { fbmSimplex3d } from "@vgpu/wgsl-std/noise/simplex";
import { srgbToLinear3 } from "@vgpu/wgsl-std/color";

/** The colours of the six promises' concepts in their order on the page (src/data/terms.ts), sRGB in rgb. */
struct Palette {
  tones: array<vec4f, 6>,
}

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<uniform> palette: Palette;
@group(0) @binding(2) var photo: texture_2d<f32>;
@group(0) @binding(3) var glow: texture_2d<f32>;
@group(0) @binding(4) var haze: texture_2d<f32>;
@group(0) @binding(5) var filtering: sampler;

// Measured on the photograph, in its uv: the first niche's opening, every opening's size, and the step to the next
// column and row (three columns, two rows).
const FIRST = vec2f(0.165, 0.165);
const SIZE = vec2f(0.175, 0.29);
const STEP = vec2f(0.25, 0.362);

@fragment fn fs_main(@location(0) uv: vec2f, @builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = photoUv(uv, frame);
  let q = square(p, frame);
  let t = frame.time;
  let base = textureSampleLevel(photo, filtering, p, 0.0).rgb;
  let bloom = textureSampleLevel(glow, filtering, p, 0.0).rgb;
  let halo = textureSampleLevel(haze, filtering, p, 0.0).rgb;

  // The niche this point belongs to, and how high up in it the point is.
  let cell = clamp(round((p - FIRST - SIZE * 0.5) / STEP), vec2f(0.0), vec2f(2.0, 1.0));
  let index = u32(cell.y * 3.0 + cell.x);
  let low = FIRST + cell * STEP;
  let inside = rect(p, low, low + SIZE, 0.004);
  let height = clamp((low.y + SIZE.y - p.y) / SIZE.y, 0.0, 1.0);

  // Inside, the floor's light rises past white; a focused niche takes its concept's colour.
  let tone = colour(index);
  let level = strength(index);
  let on = entrance(index);
  let lifted = expand(base, mix(1.0, frame.headroom, on));
  var color = mix(lifted, lifted * tone * 1.3 * level, inside * on);

  // Smoke rising from the floor, lit from below.
  let rise = vec3f(q.x * 7.0, q.y * 4.5 + t * 0.16, t * 0.05 + f32(index) * 3.1);
  let smoke = smoothstep(-0.15, 0.7, fbmSimplex3d(rise, 4, 2.0, 0.5));
  color += tone * smoke * inside * exp(-height * 2.4) * 0.16 * level * on;

  // The glow on the wall mixes the colours of the niches around it, by distance.
  var spill = vec3f(0.0);
  var weight = 0.0;
  for (var i = 0u; i < 6u; i++) {
    let source = FIRST + vec2f(f32(i % 3u), f32(i / 3u)) * STEP + SIZE * vec2f(0.5, 0.85);
    let d = square(p - source, frame);
    let w = exp(-dot(d, d) * 28.0) + 0.0001;
    spill += colour(i) * strength(i) * entrance(i) * w;
    weight += w;
  }
  color += (bloom * 0.55 + halo * 1.05) * spill / weight;

  return present(color, frame.headroom, position.xy);
}

/** Niche `i`'s light as linear colour: white, turning to its concept's colour as its promise is focused. */
fn colour(i: u32) -> vec3f {
  let tone = srgbToLinear3(palette.tones[i].rgb);
  return mix(vec3f(1.0), tone / max(max(tone.r, tone.g), max(tone.b, 0.001)), focused(i));
}

/** How bright niche `i` burns: it breathes, and nearly doubles while its promise is focused. */
fn strength(i: u32) -> f32 {
  return 0.9 + 0.1 * sin(frame.time * 0.6 + f32(i) * 1.9) + 0.9 * focused(i);
}

/** 0 to 1: how much niche `i`'s promise is hovered, focused or being read. */
fn focused(i: u32) -> f32 {
  return frame.focus[i / 4u][i % 4u];
}

/** 0 to 1: niche `i` coming on, in page order. */
fn entrance(i: u32) -> f32 {
  return smoothstep(f32(i) * 0.09, f32(i) * 0.09 + 0.3, frame.intro);
}
