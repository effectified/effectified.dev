// The first step of a photograph's glow: its highlights, at the size of the target it renders into.
import { luminanceThreshold } from "@vgpu/wgsl-std/color";

@group(0) @binding(0) var photo: texture_2d<f32>;
@group(0) @binding(1) var filtering: sampler;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  // Four bilinear taps cover the 4x4 photograph pixels under one pixel of a quarter-size target, so small lights
  // (the far cubes of the field) are not skipped.
  let texel = 1.0 / vec2f(textureDimensions(photo));
  let sum = textureSampleLevel(photo, filtering, uv + vec2f(-1.0, -1.0) * texel, 0.0).rgb
    + textureSampleLevel(photo, filtering, uv + vec2f(1.0, -1.0) * texel, 0.0).rgb
    + textureSampleLevel(photo, filtering, uv + vec2f(-1.0, 1.0) * texel, 0.0).rgb
    + textureSampleLevel(photo, filtering, uv + vec2f(1.0, 1.0) * texel, 0.0).rgb;
  return vec4f(luminanceThreshold(sum * 0.25, 0.3, 0.3), 1.0);
}
