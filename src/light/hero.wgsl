// The hero's light. The cube between the two stone brackets glows past white; its light escapes through the gaps in
// shafts through drifting fog, takes on the site's colours as it travels, catches the dust it passes and shimmers on
// the wet floor. The pointer stirs the fog and scatters the dust, the cube leans toward it, and a press makes it pulse.
import { Frame, dust, expand, fog, photoUv, pixelSize, pow2, present, rect, square, whiteLight } from "./common.wgsl";
import { simplex3d } from "@vgpu/wgsl-std/noise/simplex";
import { luminance } from "@vgpu/wgsl-std/color";

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var photo: texture_2d<f32>;
@group(0) @binding(2) var glow: texture_2d<f32>;
@group(0) @binding(3) var haze: texture_2d<f32>;
@group(0) @binding(4) var shadow: texture_2d<f32>;
@group(0) @binding(5) var filtering: sampler;

// Measured on the photograph, in its uv: the cube's centre and half size, where the floor begins, and the six blocks
// of stone (x0, y0, x1, y1) of the two brackets, each a column with an arm above and below reaching for the cube.
const CUBE = vec2f(0.7517, 0.4883);
const CUBE_HALF = vec2f(0.0295, 0.05);
const FLOOR = 0.7;
const LEFT_COLUMN = vec4f(0.559, 0.207, 0.66, 0.728);
const LEFT_TOP = vec4f(0.66, 0.207, 0.693, 0.323);
const LEFT_BOTTOM = vec4f(0.66, 0.636, 0.693, 0.728);
const RIGHT_COLUMN = vec4f(0.842, 0.21, 0.935, 0.728);
const RIGHT_TOP = vec4f(0.806, 0.21, 0.842, 0.323);
const RIGHT_BOTTOM = vec4f(0.806, 0.636, 0.842, 0.728);

@fragment fn fs_main(@location(0) uv: vec2f, @builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = photoUv(uv, frame);
  let q = square(p, frame);
  let t = frame.time;
  let intro = smoothstep(0.0, 1.0, frame.intro);
  let base = textureSampleLevel(photo, filtering, p, 0.0).rgb;
  let seen = textureSampleLevel(shadow, filtering, p, 0.0);
  let bloom = textureSampleLevel(glow, filtering, p, 0.0).rgb;
  let halo = textureSampleLevel(haze, filtering, p, 0.0).rgb;

  let cube = square(CUBE, frame);
  let pointer = square(photoUv(frame.pointer, frame), frame);
  let toCube = q - cube;
  let toPointer = q - pointer;
  let span = length(toCube);

  // The cube breathes, leans toward a pointer near it, and pulses after a press.
  let attention = frame.presence * exp(-dot(pointer - cube, pointer - cube) * 12.0);
  let age = frame.press.z;
  let pulse = frame.press.w * exp(-age * 2.0) * (1.0 - exp(-age * 24.0));
  let beat = 0.95 + 0.05 * sin(t * 0.8) + 0.03 * sin(t * 2.1 + 1.3) + 0.35 * attention + 1.1 * pulse;
  let energy = beat * intro;

  // Light leaves the cube pure white and cools or warms a little as it travels, around the cube and over time.
  let hue = whiteLight(t * 0.025 + atan2(toCube.y, toCube.x) * 0.07);
  let tint = mix(hue, vec3f(1.0), exp(-span * 8.0));

  var color = expand(base, mix(1.0, frame.headroom, intro));
  color *= mix(1.0, beat, rect(p, CUBE - CUBE_HALF, CUBE + CUBE_HALF, 0.004) * intro);

  // Shafts: light the cube sends past the stone, in fog the pointer stirs as it moves through.
  let stir = frame.presence * exp(-dot(toPointer, toPointer) * 28.0);
  let density = fog(q + vec2f(-toPointer.y, toPointer.x) * stir * 0.9, t, vec2f(-0.02, -0.006));
  let shafts = smoothstep(-0.55, 0.9, simplex3d(vec3f(toCube / max(span, 0.0001) * 3.2, t * 0.06)));
  let falloff = 1.0 / (1.0 + span * span * 20.0);
  let open = seen.r * (1.0 - seen.g);
  color += tint * open * falloff * (0.2 + 0.8 * density) * (0.4 + 0.6 * shafts) * 0.4 * energy;

  // The photograph's own glow, coloured like the light that made it.
  color += (bloom * 0.4 + halo * 0.85) * tint * energy;

  // A press sends a ring of light out through the fog.
  let pressAt = square(photoUv(frame.press.xy, frame), frame);
  let radius = age * 0.55;
  let ring = frame.press.w * exp(-pow2((length(q - pressAt) - radius) / 0.025)) * exp(-age * 1.4);
  color += hue * ring * (0.3 + density) * 0.35 * intro;

  // The wet floor: its reflections ripple, and a column of coloured light shimmers under the cube.
  let wet = smoothstep(FLOOR, FLOOR + 0.04, p.y) * intro;
  let ripple = simplex3d(vec3f(q.x * 6.0, p.y * 46.0 - t * 0.7, t * 0.2));
  color *= 1.0 + wet * ripple * 0.24 * smoothstep(0.08, 0.5, luminance(base));
  let column = exp(-pow2(toCube.x / (0.035 + (p.y - FLOOR) * 0.3)));
  color += tint * wet * column * (0.6 + 0.4 * ripple) * 0.07 * energy;

  // Dust, seen only where the light reaches it; the pointer sweeps it aside.
  let pixel = pixelSize(frame);
  let specks = dust(q, 30.0, t, pixel * 1.25, pointer, frame.presence * 0.9)
    + 0.45 * dust(q + 3.7, 58.0, t * 0.8, pixel, pointer, frame.presence * 0.7);
  let reach = open / (1.0 + span * span * 18.0);
  color += mix(vec3f(1.0), hue, 0.35) * specks * reach * 0.9 * sqrt(frame.headroom) * intro;

  return present(color, frame.headroom, position.xy);
}

/** Baked once: r is how much of the cube's face a point sees past the stone, g whether the point is stone. */
@fragment fn fs_bake(@location(0) uv: vec2f) -> @location(0) vec4f {
  var stones = array<vec4f, 6>(LEFT_COLUMN, LEFT_TOP, LEFT_BOTTOM, RIGHT_COLUMN, RIGHT_TOP, RIGHT_BOTTOM);
  // Visibility is the same in photograph uv as in square units: an axis-aligned stretch keeps what a segment crosses.
  var seen = 0.0;
  for (var i = 0; i < 8; i++) {
    for (var j = 0; j < 8; j++) {
      let light = CUBE + CUBE_HALF * (vec2f(f32(i), f32(j)) / 3.5 - 1.0);
      var open = 1.0;
      for (var k = 0; k < 6; k++) {
        if (crosses(light, uv, stones[k])) {
          open = 0.0;
          break;
        }
      }
      seen += open;
    }
  }
  var stone = 0.0;
  for (var k = 0; k < 6; k++) {
    stone = max(stone, rect(uv, stones[k].xy, stones[k].zw, 0.002));
  }
  return vec4f(seen / 64.0, stone, 0.0, 1.0);
}

/** Whether the segment from `a` to `b` crosses the rectangle `box` (x0, y0, x1, y1). */
fn crosses(a: vec2f, b: vec2f, box: vec4f) -> bool {
  let d = b - a;
  let inverse = 1.0 / select(d, vec2f(0.0000001), abs(d) < vec2f(0.0000001));
  let t0 = (box.xy - a) * inverse;
  let t1 = (box.zw - a) * inverse;
  let enter = max(min(t0.x, t1.x), min(t0.y, t1.y));
  let leave = min(max(t0.x, t1.x), max(t0.y, t1.y));
  return leave >= max(enter, 0.0) && enter <= 1.0;
}
