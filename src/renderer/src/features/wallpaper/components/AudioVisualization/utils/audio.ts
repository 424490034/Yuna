export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

export const clamp01 = (value: number) => clamp(value, 0, 1);

export const lerp = (from: number, to: number, t: number) => from + (to - from) * t;

export const rand = (min: number, max: number) => min + Math.random() * (max - min);

export const avgRange = (
  arr: Uint8Array,
  startIndexInclusive: number,
  endIndexExclusive: number,
) => {
  const start = Math.max(0, Math.min(arr.length, startIndexInclusive));
  const end = Math.max(start, Math.min(arr.length, endIndexExclusive));
  const len = end - start;
  if (len <= 0) return 0;
  let sum = 0;
  for (let i = start; i < end; i++) sum += arr[i] ?? 0;
  return sum / len;
};

export const energy01 = (value0To255: number) => clamp01(value0To255 / 255);

