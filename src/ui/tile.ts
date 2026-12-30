// Turns the icon of any site into a square tile, so that hundreds of different
// icons look like one set: the drawing always at a similar size, on a ground it
// can be seen on, and icons made as full squares filling the tile.
type Picture = CanvasImageSource & { width: number; height: number };
type Paint = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
type Colour = [number, number, number];

const DARK = "#1b1f24";

export function paintTile(to: Paint, picture: Picture, x: number, y: number, size: number): void {
  const n = Math.max(16, Math.min(256, Math.max(picture.width, picture.height)));
  const ctx = new OffscreenCanvas(n, n).getContext("2d", { willReadFrequently: true })!;
  const fit = n / Math.max(picture.width, picture.height);
  const [w, h] = [picture.width * fit, picture.height * fit];
  ctx.drawImage(picture, (n - w) / 2, (n - h) / 2, w, h);
  const { data } = ctx.getImageData(0, 0, n, n);
  const at = (px: number, py: number) => (Math.min(n - 1, Math.max(0, Math.round(py))) * n + Math.min(n - 1, Math.max(0, Math.round(px)))) * 4;
  const colour = (i: number): Colour => [data[i]!, data[i + 1]!, data[i + 2]!];
  const far = (i: number, c: Colour) => Math.abs(data[i]! - c[0]) + Math.abs(data[i + 1]! - c[1]) + Math.abs(data[i + 2]! - c[2]) > 60;

  // The most common colour among some pixels, if most of them have it.
  const common = (pixels: number[]): Colour | null => {
    const middle = (part: number) => pixels.map((i) => data[i + part]!).sort((a, b) => a - b)[pixels.length >> 1]!;
    const c: Colour = [middle(0), middle(1), middle(2)];
    return pixels.filter((i) => far(i, c)).length < pixels.length * 0.2 ? c : null;
  };
  // What is drawn: everything that is not see-through and not the ground.
  const drawn = (ground: Colour | null, [left, top, right, bottom] = [0, 0, n - 1, n - 1]) => {
    let [x0, y0, x1, y1, count, light] = [n, n, -1, -1, 0, 0];
    for (let py = top; py <= bottom; py++)
      for (let px = left; px <= right; px++) {
        const i = (py * n + px) * 4;
        if (data[i + 3]! < 40 || (ground && !far(i, ground))) continue;
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
        count++;
        light += 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!;
      }
    const [bw, bh] = [x1 - x0 + 1, y1 - y0 + 1];
    return { x0, y0, bw, bh, full: count / Math.max(1, bw * bh), light: light / Math.max(1, count) / 255, some: count > 0 };
  };
  type Box = ReturnType<typeof drawn>;
  const rim = ({ x0, y0, bw, bh }: Pick<Box, "x0" | "y0" | "bw" | "bh">, inset: number, from: number, to: number) => {
    const pixels: number[] = [];
    for (let k = from; k <= to; k += 1 / n)
      pixels.push(
        at(x0 + k * bw, y0 + inset * bh), at(x0 + k * bw, y0 + bh - 1 - inset * bh),
        at(x0 + inset * bw, y0 + k * bh), at(x0 + bw - 1 - inset * bw, y0 + k * bh),
      );
    return pixels;
  };
  const put = (ground: string, box: Pick<Box, "x0" | "y0" | "bw" | "bh">, part: number) => {
    to.fillStyle = ground;
    to.fillRect(x, y, size, size);
    const grow = (size * part) / Math.max(box.bw, box.bh);
    to.imageSmoothingEnabled = true;
    to.imageSmoothingQuality = "high";
    to.drawImage(ctx.canvas, box.x0, box.y0, box.bw, box.bh, x + (size - box.bw * grow) / 2, y + (size - box.bh * grow) / 2, box.bw * grow, box.bh * grow);
  };
  const css = (c: Colour) => `rgb(${c})`;

  const all = { x0: 0, y0: 0, bw: n, bh: n };
  const outer = rim(all, 0, 0, 1);
  const opaque = outer.filter((i) => data[i + 3]! > 200).length > outer.length * 0.97;
  const ground = opaque ? common(outer) : null;
  if (opaque && !ground) return put("#fff", all, 1);

  const box = drawn(ground);
  if (!box.some) return put(ground ? css(ground) : "#fff", all, 1);
  // A square of its own, usually with round corners: it becomes the tile.
  const even = Math.min(box.bw, box.bh) / Math.max(box.bw, box.bh);
  const edge = rim(box, 0.05, 0.27, 0.73);
  if (even > 0.92 && box.full > 0.9 && Math.max(box.bw, box.bh) > n * 0.5 && edge.every((i) => data[i + 3]! > 200 && !(ground && !far(i, ground))))
    return put(css(common(edge) ?? colour(edge[0]!)), box, 1);

  const part = Math.max(box.bw, box.bh) / n;
  const usual = even < 0.62 ? 0.8 : 0.7;
  put(ground ? css(ground) : box.light > 0.82 ? DARK : "#fff", box, ground ? Math.min(0.8, Math.max(0.58, part)) : usual);
}
