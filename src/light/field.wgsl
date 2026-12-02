// The closing field: a wave of light rolls from the foreground to the horizon, and each wrapped library it reaches
// flares past white for a moment. Low fog drifts over the floor, the horizon breathes, and a press sends a
// ring of light out across the field from where it landed.
import { Frame, expand, fog, photoUv, pow2, present, whiteLight } from "./common.wgsl";
import { simplex3d } from "@vgpu/wgsl-std/noise/simplex";
import { luminance } from "@vgpu/wgsl-std/color";

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var photo: texture_2d<f32>;
@group(0) @binding(2) var glow: texture_2d<f32>;
@group(0) @binding(3) var haze: texture_2d<f32>;
@group(0) @binding(4) var filtering: sampler;

// Measured on the photograph, in its uv: the horizon, and the x where the rows of cubes meet it.
const HORIZON = 0.556;
const VANISH = 0.861;
// The wave: how far into the field it travels before the next one starts (in depth units, 1 at the bottom edge),
// and its speed in depth units per second.
const REACH = 46.0;
const SPEED = 4.5;

@fragment fn fs_main(@location(0) uv: vec2f, @builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = photoUv(uv, frame);
  let t = frame.time;
  let intro = smoothstep(0.0, 1.0, frame.intro);
  let base = textureSampleLevel(photo, filtering, p, 0.0).rgb;
  let bloom = textureSampleLevel(glow, filtering, p, 0.0).rgb;
  let halo = textureSampleLevel(haze, filtering, p, 0.0).rgb;

  // Where on the floor plane a point is: its depth into the field and its distance to the side.
  let field = floorAt(p);
  let ground = smoothstep(HORIZON, HORIZON + 0.012, p.y);
  let near = 1.0 - smoothstep(16.0, 42.0, field.y);

  // One wave at a time travels out; a press sends a ring out from where it landed.
  let front = (t * SPEED) % REACH - 3.0;
  let wave = exp(-pow2((field.y - front) / (1.2 + field.y * 0.09)));
  let pressed = floorAt(photoUv(frame.press.xy, frame));
  let age = frame.press.z;
  let ring = frame.press.w * exp(-pow2((length(field - pressed) - age * 7.0) / (0.7 + field.y * 0.05))) * exp(-age * 0.4);
  let crest = max(wave, ring) * ground * near * intro;

  // The cubes and their reflections are the photograph's bright parts: the crest lifts them past white.
  let lit = smoothstep(0.2, 0.75, luminance(base));
  let hue = whiteLight(field.x * 0.035 + field.y * 0.012 - t * 0.02);
  let shimmer = 1.0 + 0.12 * simplex3d(vec3f(field * 0.25, t * 0.15)) * lit * ground * intro;
  var color = expand(base, mix(1.0, frame.headroom, intro)) * shimmer * (1.0 + crest * lit * 2.0);
  color += base * lit * crest * hue * 3.0;
  color += (bloom * 0.45 + halo * 0.85) * (0.4 + 1.5 * crest) * mix(vec3f(1.0), hue, 0.35 + 0.5 * crest) * intro;

  // Low fog drifting sideways over the floor, lit by the cubes around it.
  let mist = fog(field * 0.07, t, vec2f(0.05, 0.0)) * ground * (1.0 - smoothstep(4.0, 30.0, field.y));
  color += (vec3f(0.012, 0.013, 0.016) + halo * 1.6) * mist * 0.6 * intro;

  // The horizon breathes.
  let band = exp(-pow2((p.y - HORIZON) / 0.012)) * (0.035 + 0.015 * sin(t * 0.4));
  color += whiteLight(t * 0.02 + p.x * 0.3) * band * intro;

  return present(color, frame.headroom, position.xy);
}

/** A photograph point on the floor plane: x is the distance to the side, y the depth (1 at the bottom edge). */
fn floorAt(p: vec2f) -> vec2f {
  let depth = (1.0 - HORIZON) / max(p.y - HORIZON, 0.002);
  return vec2f((p.x - VANISH) * frame.image.x / frame.image.y * depth, depth);
}
