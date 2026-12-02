// The pipeline band's light: three spotlights through dusty air, over the raw stone, the stone in brackets and the
// lit cube. Every few seconds a pulse runs along the ledge from the first station to the last, waking each spotlight
// as it passes, and the cube flares when it arrives. A station's spotlight brightens while its card is hovered.
import { Frame, dust, expand, fog, photoUv, pixelSize, pow2, present, rect, square, whiteLight } from "./common.wgsl";

@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var photo: texture_2d<f32>;
@group(0) @binding(2) var glow: texture_2d<f32>;
@group(0) @binding(3) var haze: texture_2d<f32>;
@group(0) @binding(4) var filtering: sampler;

// Measured on the photograph, in its uv: the lamps above, the stations below them, the cube, and the ledge's edge.
const LAMPS = vec3f(0.177, 0.503, 0.822);
const STATIONS = vec3f(0.172, 0.5, 0.8257);
const CUBE = vec2f(0.8257, 0.65);
const CUBE_HALF = vec2f(0.0542, 0.1646);
const LEDGE = 0.806;
// Seconds between pulses.
const PERIOD = 7.5;

@fragment fn fs_main(@location(0) uv: vec2f, @builtin(position) position: vec4f) -> @location(0) vec4f {
  let p = photoUv(uv, frame);
  let q = square(p, frame);
  let t = frame.time;
  let intro = smoothstep(0.0, 1.0, frame.intro);
  let base = textureSampleLevel(photo, filtering, p, 0.0).rgb;
  let bloom = textureSampleLevel(glow, filtering, p, 0.0).rgb;
  let halo = textureSampleLevel(haze, filtering, p, 0.0).rgb;

  // The pulse: its front crosses from the first station to the cube, then the cube flares.
  let cycle = fract(t / PERIOD);
  let head = mix(0.06, STATIONS.z, smoothstep(0.0, 0.62, cycle));
  let running = smoothstep(0.0, 0.04, cycle) * (1.0 - smoothstep(0.62, 0.7, cycle)) * intro;
  let flare = exp(-pow2((cycle - 0.65) / 0.05)) * intro;

  // Spotlights: a cone of light under each lamp, stopping at the ledge. The last is the cube's, in its colours.
  var lamps = LAMPS;
  var stations = STATIONS;
  var beams = vec3f(0.0);
  for (var i = 0; i < 3; i++) {
    let lamp = square(vec2f(lamps[i], -0.05), frame);
    let below = q - lamp;
    let width = 0.012 + below.y * 0.17;
    let cone = exp(-below.x * below.x / (width * width)) * smoothstep(0.0, 0.3, below.y)
      * (1.0 - smoothstep(LEDGE - 0.03, LEDGE + 0.01, p.y));
    let wake = exp(-pow2((head - stations[i]) / 0.08)) * running;
    let level = 0.55 + 0.7 * wake + 0.8 * frame.focus[0][i];
    let light = select(vec3f(1.0, 0.97, 0.93), whiteLight(t * 0.04), i == 2);
    beams += light * cone * level;
  }
  let density = fog(q, t, vec2f(0.012, -0.004));

  var color = expand(base, mix(1.0, frame.headroom, intro));
  color += beams * (0.25 + 0.75 * density) * 0.09 * intro;

  // Dust drifting through the beams.
  let pixel = pixelSize(frame);
  let pointer = square(photoUv(frame.pointer, frame), frame);
  let specks = dust(q, 30.0, t, pixel * 1.4, pointer, frame.presence * 0.8)
    + 0.6 * dust(q + 5.3, 55.0, t * 0.8, pixel, pointer, frame.presence * 0.6);
  color += beams * specks * 0.32 * sqrt(frame.headroom) * intro;

  // The cube: past white, its glow drifting warm to cool, flaring when the pulse arrives.
  let face = rect(p, CUBE - CUBE_HALF, CUBE + CUBE_HALF, 0.003);
  color *= 1.0 + face * flare * 0.9;
  let cubeTint = whiteLight(t * 0.04 + p.y * 0.4);
  color += (bloom * 0.4 + halo * 0.8) * cubeTint * (0.5 + 1.4 * flare) * intro;

  // The pulse along the ledge: a sharp front, a fading trail, its light washing down the ledge's face.
  let behind = head - p.x;
  let trail = select(exp(-behind * behind / 0.00002), exp(-behind / 0.1), behind > 0.0);
  let edge = exp(-pow2((p.y - LEDGE) / 0.0045)) + 0.22 * exp(-pow2((p.y - LEDGE - 0.035) / 0.035));
  color += whiteLight(p.x * 0.9 + t * 0.02) * edge * trail * running * 1.5 * mix(1.0, frame.headroom, 0.6);

  return present(color, frame.headroom, position.xy);
}
