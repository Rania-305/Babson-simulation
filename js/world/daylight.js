// Shared time-of-day state. The sky system writes these; buildings, lamps, and
// foliage read them. The { value } objects can be used directly as shader uniforms.
export const daylight = {
  hour: { value: 14 }, // 0–24
  night: { value: 0 }, // 0 = full day, 1 = full night
  windowGlow: { value: 0 }, // 0–1, how strongly lit windows shine
  lampGlow: { value: 0 }, // 0–1, how strongly lamps and their light pools shine
};
