/** WCAG 2.2 contrast maths (https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio). */
export type Rgb = readonly [number, number, number];

/** Parses `#rrggbb` or `rgb(r g b / a)`; alpha defaults to 1. */
export function parseColor(value: string): { rgb: Rgb; alpha: number } {
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex?.[1]) {
    const n = Number.parseInt(hex[1], 16);
    return { rgb: [(n >> 16) & 255, (n >> 8) & 255, n & 255], alpha: 1 };
  }
  const fn = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)(?:\s*\/\s*([\d.]+))?\s*\)$/.exec(value);
  if (fn) {
    return {
      rgb: [Number(fn[1]), Number(fn[2]), Number(fn[3])],
      alpha: fn[4] === undefined ? 1 : Number(fn[4]),
    };
  }
  throw new Error(`Unsupported colour: ${value}`);
}

/** Source-over compositing of `fg` (with alpha) on an opaque `bg`. */
export function composite(fg: string, bg: string): Rgb {
  const top = parseColor(fg);
  const base = parseColor(bg).rgb;
  return [0, 1, 2].map((i) =>
    Math.round((top.rgb[i] as number) * top.alpha + (base[i] as number) * (1 - top.alpha)),
  ) as unknown as Rgb;
}

/**
 * Relative luminance: linearise each sRGB channel (undo the gamma curve), then weight
 * by how sensitive the eye is to red, green and blue.
 */
export function relativeLuminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** (L_lighter + 0.05) / (L_darker + 0.05), from 1 (identical) to 21 (black on white). */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
}

/** Ratio of two CSS colour strings; `fg` may be translucent over `bg`. */
export function contrastOf(fg: string, bg: string): number {
  return contrastRatio(composite(fg, bg), parseColor(bg).rgb);
}
