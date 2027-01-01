// Xử lý ảnh xám để đọc được cả mã QR nhỏ: phóng to (Lanczos), làm nét, rồi mới giải mã.
import { readBlurred } from './deblur.js';

export function resize(src, w, h, W, H) {
  const lanczos = x => { x = Math.abs(x); if (x < 1e-6) return 1; if (x >= 3) return 0; const p = Math.PI * x; return 3 * Math.sin(p) * Math.sin(p / 3) / (p * p); };
  const axis = (n, N) => {
    const r = n / N, s = Math.max(1, r), K = Math.ceil(6 * s) + 1, at = new Int32Array(N), wt = new Float32Array(N * K);
    for (let i = 0; i < N; i++) {
      const c = (i + .5) * r - .5; at[i] = Math.ceil(c - 3 * s);
      let sum = 0;
      for (let k = 0; k < K; k++) sum += wt[i * K + k] = lanczos((at[i] + k - c) / s);
      for (let k = 0; k < K; k++) wt[i * K + k] /= sum;
    }
    return { at, wt, K };
  };
  const ax = axis(w, W), ay = axis(h, H), tmp = new Float32Array(W * h), out = new Uint8ClampedArray(W * H);
  const clamp = (v, n) => v < 0 ? 0 : v >= n ? n - 1 : v;
  for (let y = 0; y < h; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    for (let k = 0; k < ax.K; k++) v += ax.wt[x * ax.K + k] * src[y * w + clamp(ax.at[x] + k, w)];
    tmp[y * W + x] = v;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = 0;
    for (let k = 0; k < ay.K; k++) v += ay.wt[y * ay.K + k] * tmp[clamp(ay.at[y] + k, h) * W + x];
    out[y * W + x] = v;
  }
  return out;
}

export function sharpen(src, w, h, radius, amount) {
  const b = Float32Array.from(src), t = new Float32Array(w * h), r = Math.max(1, Math.round(radius)), n = 2 * r + 1;
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += b[y * w + Math.min(w - 1, Math.max(0, k))];
      for (let x = 0; x < w; x++) { t[y * w + x] = s / n; s += b[y * w + Math.min(w - 1, x + r + 1)] - b[y * w + Math.max(0, x - r)]; }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += t[Math.min(h - 1, Math.max(0, k)) * w + x];
      for (let y = 0; y < h; y++) { b[y * w + x] = s / n; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; }
    }
  }
  const o = new Uint8ClampedArray(w * h);
  for (let i = 0; i < o.length; i++) o[i] = src[i] + amount * (src[i] - b[i]);
  return o;
}

function crop({ data, width }, x0, y0, w, h) {
  const o = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) o.set(data.subarray((y0 + y) * width + x0, (y0 + y) * width + x0 + w), y * w);
  return o;
}

// gray: {data, width, height} một byte mỗi điểm. accept(text) quyết định có phải QR của thẻ không.
// onBlur: được gọi khi phải chuyển sang khử mờ; budget: thời gian tối đa cho việc đó, tính bằng mili giây.
export async function findQr(gray, readBarcodes, accept, { onBlur, budget = 6000 } = {}) {
  const { width: w, height: h } = gray, spots = [];
  let other = false; // đã đọc được một mã QR không phải của thẻ
  const scan = async (d, W, H, binarizer, note) => {
    const rgba = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < d.length; i++) { rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = d[i]; rgba[4 * i + 3] = 255; }
    const found = await readBarcodes({ data: rgba, width: W, height: H, colorSpace: 'srgb' }, { formats: ['QRCode'], tryHarder: true, returnErrors: true, binarizer });
    for (const f of found) {
      if (f.isValid && accept(f.text)) return f.text;
      other ||= f.isValid;
      if (note && !f.isValid) note(f.position);
    }
    return null;
  };

  // 1. Quét cả ảnh. QR nhỏ thường chỉ tìm được vị trí, chưa giải mã được.
  const long = Math.max(w, h), sizes = [...new Set([Math.min(1, 1600 / long), 1])];
  for (const s of sizes) {
    const W = Math.round(w * s), H = Math.round(h * s), base = s === 1 ? gray.data : resize(gray.data, w, h, W, H);
    const note = p => {
      const q = [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft], xs = q.map(c => c.x / s), ys = q.map(c => c.y / s);
      const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], bw = box[2] - box[0], bh = box[3] - box[1];
      if (bw > 30 && bh > 30 && bw / bh < 1.6 && bh / bw < 1.6) spots.push(box);
    };
    for (const amount of [0, 2]) {
      const d = amount ? sharpen(base, W, H, 1, amount) : base;
      for (const b of ['LocalAverage', 'GlobalHistogram']) { const t = await scan(d, W, H, b, note); if (t) return t; }
    }
    if (spots.length) break;
  }

  // 2. Cắt vùng nghi có QR, phóng to và làm nét nhiều mức.
  const tried = [];
  for (const [x0, y0, x1, y1] of spots) {
    if (tried.some(t => Math.abs(t[0] - x0) + Math.abs(t[1] - y0) < 12)) continue;
    tried.push([x0, y0]);
    if (tried.length > 3) break;
    const pad = Math.max(4, (x1 - x0) * .1), X = Math.max(0, Math.floor(x0 - pad)), Y = Math.max(0, Math.floor(y0 - pad));
    const cw = Math.min(w, Math.ceil(x1 + pad)) - X, ch = Math.min(h, Math.ceil(y1 + pad)) - Y, c = crop(gray, X, Y, cw, ch);
    for (const side of [360, 540, 270, 630, 720]) {
      const k = side / Math.max(cw, ch), W = Math.round(cw * k), H = Math.round(ch * k), big = resize(c, cw, ch, W, H);
      for (const [r, a] of [[1, 3], [.75, 2], [1.25, 2], [.5, 1]]) {
        const d = sharpen(big, W, H, r * k, a);
        for (const b of ['GlobalHistogram', 'LocalAverage']) { const t = await scan(d, W, H, b); if (t) return t; }
      }
    }
  }

  // 3. Ảnh mờ: khử mờ vùng giống mã QR.
  if (other) return null;
  return readBlurred(gray, async ({ data, width: W, height: H }) => await scan(data, W, H, 'LocalAverage') || scan(data, W, H, 'GlobalHistogram'), budget, onBlur);
}
