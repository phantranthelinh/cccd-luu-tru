// Cứu ảnh mờ: đoán vùng có mã QR rồi khử mờ bằng bộ lọc Wiener, thử lần lượt các kiểu mờ hay gặp.
import { resize } from './image.js';

const SIDE = 256, FILL = 250, MARGIN = 1.25, MODULES = 41; // QR trên thẻ có khoảng 41 ô mỗi cạnh

// Khi mờ, ba ô vuông ở góc QR không còn nhận ra được, nhưng QR vẫn là hình vuông dày đặc chi tiết đều khắp, xung quanh trống.
function qrSpots({ data, width, height }) {
  const s = Math.min(1, 1000 / Math.max(width, height)), w = Math.round(width * s), h = Math.round(height * s), q = w + 1;
  const d = s < 1 ? resize(data, width, height, w, h) : data;
  const integral = value => {
    const t = new Float64Array(q * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += value(y * w + x, x, y); t[(y + 1) * q + x + 1] = t[y * q + x + 1] + row; } }
    return t;
  };
  const mean = (t, x0, y0, x1, y1) => {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(w, x1); y1 = Math.min(h, y1);
    return (t[y1 * q + x1] - t[y0 * q + x1] - t[y1 * q + x0] + t[y0 * q + x0]) / ((x1 - x0) * (y1 - y0));
  };
  const light = integral(i => d[i]), found = [], cells = new Float64Array(16);
  let detail, radius = 0;
  for (let side = 48; side <= .8 * Math.min(w, h); side = Math.ceil(side * 1.12)) {
    const r = Math.max(3, Math.round(side / 14)), n = side >> 2, step = Math.max(2, side >> 4), gap = Math.max(5, side >> 3);
    if (r > radius * 1.3) { radius = r; detail = integral((i, x, y) => (d[i] - mean(light, x - r, y - r, x + r + 1, y + r + 1)) ** 2); }
    for (let y = 0; y + 4 * n <= h; y += step) for (let x = 0; x + 4 * n <= w; x += step) {
      let sum = 0;
      for (let k = 0; k < 16; k++) { const X = x + (k & 3) * n, Y = y + (k >> 2) * n; sum += cells[k] = mean(detail, X, Y, X + n, Y + n); }
      cells.sort();
      const even = cells[2] / cells[13];
      if (cells[2] < 20 || even < .45) continue;
      const X0 = Math.max(0, x - gap), Y0 = Math.max(0, y - gap), X1 = Math.min(w, x + 4 * n + gap), Y1 = Math.min(h, y + 4 * n + gap), area = (X1 - X0) * (Y1 - Y0);
      const around = (mean(detail, X0, Y0, X1, Y1) * area - sum * n * n) / (area - 16 * n * n), score = (Math.sqrt(cells[2]) - Math.sqrt(Math.max(0, around))) * even;
      if (score > 3) found.push({ score, x: x + 2 * n, y: y + 2 * n, side: 4 * n });
    }
  }
  const out = [];
  for (const f of found.sort((a, b) => b.score - a.score)) {
    if (out.some(o => Math.hypot(o.x - f.x, o.y - f.y) < .6 * Math.max(o.side, f.side))) continue;
    if (out.push(f) === 2) break;
  }
  return out.map(f => ({ x: f.x / s, y: f.y / s, side: f.side / s }));
}

const COS = Float64Array.from({ length: SIDE / 2 }, (_, i) => Math.cos(2 * Math.PI * i / SIDE)), SIN = Float64Array.from({ length: SIDE / 2 }, (_, i) => Math.sin(2 * Math.PI * i / SIDE));
function fft(re, im, inverse) {
  for (let i = 1, j = 0; i < SIDE; i++) {
    let bit = SIDE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= SIDE; len <<= 1) {
    const half = len >> 1, step = SIDE / len;
    for (let i = 0; i < SIDE; i += len) for (let k = 0; k < half; k++) {
      const c = COS[k * step], s = inverse ? SIN[k * step] : -SIN[k * step], a = i + k, b = a + half, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
}
function fft2(re, im, inverse) {
  for (let y = 0; y < SIDE; y++) fft(re.subarray(y * SIDE, (y + 1) * SIDE), im.subarray(y * SIDE, (y + 1) * SIDE), inverse);
  const a = new Float32Array(SIDE), b = new Float32Array(SIDE);
  for (let x = 0; x < SIDE; x++) {
    for (let y = 0; y < SIDE; y++) { a[y] = re[y * SIDE + x]; b[y] = im[y * SIDE + x]; }
    fft(a, b, inverse);
    for (let y = 0; y < SIDE; y++) { re[y * SIDE + x] = a[y]; im[y * SIDE + x] = b[y]; }
  }
}

// Mỗi kiểu mờ cho biết tần số (u, v) còn lại bao nhiêu phần. Độ mờ p tính theo bề rộng một ô QR.
const UNIT = FILL / MARGIN / MODULES;
const soft = p => (u, v) => Math.exp(-2 * (Math.PI * p * UNIT) ** 2 * (u * u + v * v));
const disk = p => (u, v) => { // lệch nét: 2·J1(x)/x, với J1 là hàm Bessel tính bằng tích phân
  const x = 2 * Math.PI * p * UNIT * Math.hypot(u, v);
  if (x < 1e-4) return 1;
  let s = 0;
  for (let i = 0; i < 24; i++) { const t = (i + .5) * Math.PI / 24; s += Math.cos(t - x * Math.sin(t)); }
  return s / 12 / x;
};
const streak = (p, angle) => (u, v) => { const x = Math.PI * p * UNIT * (u * Math.cos(angle) + v * Math.sin(angle)); return Math.abs(x) < 1e-4 ? 1 : Math.sin(x) / x; }; // rung tay
const BLURS = [
  ...[.5, .6, .7, .8, .9, 1].map(soft),
  ...[.8, .9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 2].map(disk),
  ...[1.7, 2, 2.3, 2.6, 2.9].flatMap(p => Array.from({ length: 16 }, (_, i) => streak(p, i * Math.PI / 16))),
];
const tables = [], freq = i => (i < SIDE / 2 ? i : i - SIDE) / SIDE;
const tableOf = b => tables[b] ??= Float32Array.from({ length: SIDE * SIDE }, (_, k) => BLURS[b](freq(k % SIDE), freq(k / SIDE | 0)));

// Ảnh nét thì hai điểm cạnh nhau khác nhau nhiều so với độ tương phản chung; QR mờ cần cứu chỉ tới khoảng 0,07.
function isSharp(d, w, h, mean) {
  let spread = 0, jump = 0;
  for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) { const i = y * w + x; spread += (d[i] - mean) ** 2; jump += (d[i] - d[i - 1]) ** 2 + (d[i] - d[i - w]) ** 2; }
  return jump > .4 * spread;
}

// Trả lần lượt các bản đã khử mờ của vùng quanh spot; vùng vốn đã nét thì không có gì để cứu.
function* sharpened({ data, width, height }, { x, y, side }, noise) {
  const size = side * MARGIN, X = Math.max(0, Math.round(x - size / 2)), Y = Math.max(0, Math.round(y - size / 2)), cw = Math.min(width - X, Math.round(size)), ch = Math.min(height - Y, Math.round(size));
  const part = new Uint8ClampedArray(cw * ch);
  for (let j = 0; j < ch; j++) part.set(data.subarray((Y + j) * width + X, (Y + j) * width + X + cw), j * cw);
  const k = FILL / Math.max(cw, ch), w = Math.round(cw * k), h = Math.round(ch * k), d = resize(part, cw, ch, w, h), left = (SIDE - w) >> 1, top = (SIDE - h) >> 1;
  const mean = d.reduce((a, b) => a + b, 0) / d.length, re = new Float32Array(SIDE * SIDE), im = new Float32Array(SIDE * SIDE);
  if (isSharp(d, w, h, mean)) return;
  // Mép nhạt dần về mức trung bình để không sinh vệt sọc.
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) re[(j + top) * SIDE + i + left] = (d[j * w + i] - mean) * Math.min(1, (Math.min(i, j, w - 1 - i, h - 1 - j) + 1) / 8);
  fft2(re, im, false);
  for (let b = 0; b < BLURS.length; b++) {
    const t = tableOf(b), a = new Float32Array(SIDE * SIDE), c = new Float32Array(SIDE * SIDE), out = new Uint8ClampedArray(w * h);
    for (let i = 0; i < a.length; i++) { const g = t[i] / (t[i] * t[i] + noise) * (1 + noise) / (SIDE * SIDE); a[i] = re[i] * g; c[i] = im[i] * g; }
    fft2(a, c, true);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out[j * w + i] = mean + a[(j + top) * SIDE + i + left];
    yield { data: out, width: w, height: h };
  }
}

// read(ảnh) trả về nội dung QR hoặc null. onBlur được gọi một lần, ngay trước khi thử bản đầu tiên. Dừng khi hết budget (mili giây); thỉnh thoảng nhường để trang không bị đơ.
export async function readBlurred(gray, read, budget, onBlur) {
  const end = Date.now() + budget, spots = qrSpots(gray);
  let rest = 0, told = false;
  for (const noise of [.003, .02]) for (const spot of spots) for (const image of sharpened(gray, spot, noise)) {
    if (!told) { told = true; onBlur?.(); }
    if (Date.now() >= end) return null;
    const text = await read(image);
    if (text) return text;
    if (Date.now() - rest > 50) { await new Promise(r => setTimeout(r)); rest = Date.now(); }
  }
  return null;
}
