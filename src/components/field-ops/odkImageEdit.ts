// Picture maths for the attachment editor.

export interface Box { x: number; y: number; w: number; h: number }

/**
 * The crop area between two points given as fractions of the picture. With a ratio
 * (width / height in pixels) the area keeps that shape and stays inside the picture.
 * Returns null for a selection too small to be meant.
 */
export function selectionFor(from: { x: number; y: number }, to: { x: number; y: number }, width: number, height: number, ratio: number | null): Box | null {
  let w = Math.abs(to.x - from.x) * width;
  let h = Math.abs(to.y - from.y) * height;
  const left = to.x < from.x;
  const up = to.y < from.y;
  if (ratio) {
    w = Math.max(w, h * ratio);
    w = Math.min(w, (left ? from.x : 1 - from.x) * width, (up ? from.y : 1 - from.y) * height * ratio);
    h = w / ratio;
  }
  if (w < 10 || h < 10) return null;
  return { x: left ? from.x - w / width : from.x, y: up ? from.y - h / height : from.y, w: w / width, h: h / height };
}

/** Changes RGBA pixels in place. Enhance stretches faded tones and sharpens a little. */
export function enhancePixels(data: Uint8ClampedArray, width: number, height: number, options: { enhance: boolean; brightness: number; contrast: number }) {
  let low = 0;
  let high = 255;
  if (options.enhance) {
    const counts = new Array<number>(256).fill(0);
    for (let i = 0; i < data.length; i += 4) counts[Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])]++;
    const cut = (data.length / 4) * 0.01;
    for (let seen = counts[0]; seen <= cut && low < 255; seen += counts[++low]);
    for (let seen = counts[255]; seen <= cut && high > 0; seen += counts[--high]);
    if (high - low < 40) { low = 0; high = 255; } // a flat picture would only gain noise
  }
  const gain = 1 + options.contrast / 100;
  const table = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) table[v] = (((v - low) * 255) / (high - low) - 128) * gain + 128 + options.brightness * 1.5;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = table[data[i]];
    data[i + 1] = table[data[i + 1]];
    data[i + 2] = table[data[i + 2]];
  }
  if (!options.enhance) return;
  const source = data.slice();
  const row = width * 4;
  for (let y = 1; y < height - 1; y++) {
    for (let i = y * row + 4, end = (y + 1) * row - 4; i < end; i += 4) {
      for (let c = i; c < i + 3; c++) {
        data[c] = source[c] * 2 - (source[c - 4] + source[c + 4] + source[c - row] + source[c + row]) / 4;
      }
    }
  }
}
