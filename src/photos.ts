export const maxBytes = 30 * 1024 * 1024;
export type Print = {
  hash: string;
  sample?: Uint8ClampedArray;
  ratio?: number;
};
export async function fingerprint(file: Blob) {
  const bytes = await file.arrayBuffer();
  const sha = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(sha), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
// A JPEG comment preserves the original digest through compression and marking.
// Never include file names, EXIF or personal identifiers.
const tag = "class-score-v1:";
export function tagged(jpeg: Blob, hash: string) {
  const text = new TextEncoder().encode(tag + hash);
  return new Blob(
    [
      jpeg.slice(0, 2),
      new Uint8Array([255, 254, 0, text.length + 2]),
      text,
      jpeg.slice(2),
    ],
    { type: "image/jpeg" },
  );
}
export async function original(file: Blob) {
  const text = await file.slice(6, 6 + tag.length + 64).text();
  return text.startsWith(tag) && /^[a-f0-9]{64}$/.test(text.slice(tag.length))
    ? text.slice(tag.length)
    : "";
}
export function print(image: HTMLImageElement, hash: string): Print {
  const w = image.naturalWidth,
    h = image.naturalHeight;
  if (!w || !h) return { hash };
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 48;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, 0, 0, 48, 48);
  return { hash, ratio: w / h, sample: ctx.getImageData(0, 0, 48, 48).data };
}
export function similar(a: Print, b: Print) {
  if (
    !a.sample ||
    !b.sample ||
    !a.ratio ||
    !b.ratio ||
    Math.abs(a.ratio / b.ratio - 1) > 0.005
  )
    return false;
  let sum = 0;
  for (let i = 0; i < a.sample.length; i++)
    sum += Math.abs(a.sample[i] - b.sample[i]);
  return sum / a.sample.length < 3;
}
