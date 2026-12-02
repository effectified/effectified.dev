// One direction of a separable Gaussian blur: nine taps folded into five bilinear samples.

struct Blur {
  /** The step between taps, in source pixels: (n, 0) blurs across, (0, n) down. */
  direction: vec2f,
}

@group(0) @binding(0) var<uniform> blur: Blur;
@group(0) @binding(1) var source: texture_2d<f32>;
@group(0) @binding(2) var filtering: sampler;

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let stride = blur.direction / vec2f(textureDimensions(source));
  let near = stride * 1.3846153846;
  let far = stride * 3.2307692308;
  let sum = textureSampleLevel(source, filtering, uv, 0.0).rgb * 0.2270270270
    + (textureSampleLevel(source, filtering, uv + near, 0.0).rgb
      + textureSampleLevel(source, filtering, uv - near, 0.0).rgb) * 0.3162162162
    + (textureSampleLevel(source, filtering, uv + far, 0.0).rgb
      + textureSampleLevel(source, filtering, uv - far, 0.0).rgb) * 0.0702702703;
  return vec4f(sum, 1.0);
}
