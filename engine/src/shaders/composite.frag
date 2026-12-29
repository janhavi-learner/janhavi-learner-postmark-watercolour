#version 300 es
precision highp float;
// Final image: paper, multiplied by every layer of paint on it.

in vec2 v_uv;
out vec4 outColor;

uniform vec3 u_view;         // zoom: scale, then the painting point (0..1, y up) at the centre
uniform vec3 u_paper;         // plain paper colour (sRGB)
uniform sampler2D u_dry;      // absorbance of dried paint (rgb)
uniform sampler2D u_wet;      // absorbance of wet paint (rgb), wetness state (a: > 1 wet)
uniform sampler2D u_tail;     // the stroke's last stretch near the finger, not yet in the wet layer
uniform sampler2D u_settled;  // the rest of the stroke (already in the wet layer), to avoid counting overlap twice
uniform float u_tailCover;    // white being painted: how much of the paint under the tail it hides
uniform float u_wetDarken;    // wet paper looks slightly darker
uniform float u_darkPace;     // how quickly deep glazes approach black (higher = faster)
uniform float u_granulation;  // how strongly pigment settles into specks and clumps
uniform vec2 u_clumpScale;    // pigment clumps across / down the stamp (sets clump size)

vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }
vec3 toSrgb(vec3 c)   { return pow(c, vec3(1.0 / 2.2)); }

// #include noise

void main() {
  // Which point of the painting this screen pixel shows.
  vec2 puv = (v_uv - 0.5) / u_view.x + u_view.yz;

  // --- Granulation: how much pigment sits at this spot, relative to an even film.
  // Settled pigment (dried paint) has clumped; fresh paint is still an even film.
  // -1..1, zero on average, so pigment is moved around rather than added.
  // Clumps (small flocks of particles), and a large slow pattern that makes some areas
  // of a wash granulate more than others.
  float clump = valueNoise(puv * u_clumpScale) * 0.6 + valueNoise(puv * u_clumpScale * 0.45) * 0.4;
  float patches = mix(0.35, 1.25, valueNoise(puv * u_clumpScale * 0.08));
  float settle = clamp((clump - 0.5) * 1.6, -1.0, 1.0) * patches;
  // Dips gain more than peaks lose: specks read as dark pigment, not as holes in the paint.
  float settled = max(1.0 + u_granulation * (settle > 0.0 ? 1.5 : 0.8) * settle, 0.0);

  vec3 dry = texture(u_dry, puv).rgb;
  vec4 wet = texture(u_wet, puv);
  // Damp paper's rgb is rim pigment still settling: it shows as it reaches the dry layer.
  if (wet.a <= 1.0) wet.rgb = vec3(0.0);
  vec4 tail = texture(u_tail, puv);
  vec4 settledStroke = texture(u_settled, puv);
  vec3 stroke = max(tail.rgb - settledStroke.rgb, 0.0);
  // White under the fingertip covers right away, before it settles into the layers.
  float covering = u_tailCover * max(tail.a - settledStroke.a, 0.0);
  // Wet paint settles as it dries: wetness state goes from ~2 (fresh) down to 1 (dry).
  float settledShare = clamp(2.0 - wet.a, 0.0, 1.0);
  float wetFactor = mix(1.0, settled, settledShare);

  // Absorbance adds up layer by layer (adding absorbance == multiplying colors): no ceiling.
  vec3 absorbance = (dry + wet.rgb) * (1.0 - covering) + stroke;
  vec3 granulated = (dry * settled + wet.rgb * wetFactor) * (1.0 - covering) + stroke;
  float total = absorbance.r + absorbance.g + absorbance.b;
  float granulationRatio = total > 0.0 ? (granulated.r + granulated.g + granulated.b) / total : 1.0;

  // Pure multiplying makes late glazes invisible: each removes a % of almost nothing.
  // A log curve makes every glaze a visible step that shrinks slowly but never stops
  // (log has no upper limit). One factor scales all channels, so deep colors stay saturated.
  float strongest = max(max(absorbance.r, absorbance.g), absorbance.b);
  if (strongest > 0.0) absorbance *= u_darkPace * log(1.0 + strongest / u_darkPace) / strongest;

  // Applied after the darkening curve so granulation gets MORE visible as glazes
  // deepen, like real watercolor, instead of disappearing into the dark.
  absorbance *= granulationRatio;

  vec3 lit = toLinear(u_paper) * exp(-absorbance);
  float wetness = max(smoothstep(1.0, 1.1, wet.a), tail.a);
  lit *= 1.0 - u_wetDarken * wetness;
  outColor = vec4(toSrgb(lit), 1.0);
}
