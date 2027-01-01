import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareZXingModule, readBarcodes, writeBarcode } from 'zxing-wasm/full';
import { findQr, resize, sharpen } from '../web/image.js';

const wasm = fs.readFileSync(new URL('../node_modules/zxing-wasm/dist/full/zxing_full.wasm', import.meta.url));
await prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.length) }, fireImmediately: true });
const TEXT = '001190001234|012345678|Trần Thị Mẫu|05031990|Nữ|Số 1 Đường Mẫu, Phường Mẫu, Quận Mẫu, Hà Nội|01012022';

// Dựng "ảnh chụp": nền xám, mã QR có cạnh `side` điểm ảnh đặt lệch, hơi mờ.
async function photo(side, w = 960, h = 1280) {
  const { symbol } = await writeBarcode(TEXT, { format: 'QRCode', scale: 1, addQuietZones: false });
  const n = symbol.width, k = 12, big = new Uint8ClampedArray(n * k * n * k);
  for (let y = 0; y < n * k; y++) for (let x = 0; x < n * k; x++) big[y * n * k + x] = symbol.data[(y / k | 0) * n + (x / k | 0)] ? 205 : 60;
  const q = resize(big, n * k, n * k, side, side), img = new Uint8ClampedArray(w * h).fill(205);
  for (let y = 0; y < side; y++) img.set(q.subarray(y * side, (y + 1) * side), (y + 211) * w + 307);
  return { data: img, width: w, height: h };
}
test('đọc QR lớn, rõ', async () => assert.equal(await findQr(await photo(400), readBarcodes, t => t === TEXT), TEXT));
test('đọc QR nhỏ như khi chụp thẻ từ xa', async () => assert.equal(await findQr(await photo(100), readBarcodes, t => t === TEXT), TEXT));
test('ảnh không có QR thì trả về null', async () => {
  assert.equal(await findQr({ data: new Uint8ClampedArray(300 * 300).fill(128), width: 300, height: 300 }, readBarcodes, () => true), null);
});
test('bỏ qua mã QR không phải của thẻ', async () => assert.equal(await findQr(await photo(400), readBarcodes, () => false), null));
test('làm nét không đổi vùng phẳng', () => assert.ok(sharpen(new Uint8ClampedArray(400).fill(90), 20, 20, 2, 3).every(v => v === 90)));

// Làm mờ ảnh như khi chụp lệch nét (đĩa tròn) hoặc rung tay (vệt thẳng), rồi thêm nhiễu hạt.
function blur({ data, width: w, height: h }, points) {
  const o = new Uint8ClampedArray(w * h); let seed = 7;
  const noise = () => { seed = Math.imul(seed, 48271) % 2147483647 >>> 0; return seed / 4294967296 * 12 - 6; };
  const at = (x, y) => data[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0;
    for (const [dx, dy] of points) v += at(x + dx, y + dy);
    o[y * w + x] = v / points.length + noise();
  }
  return { data: o, width: w, height: h };
}
const outOfFocus = r => { const p = [], n = Math.ceil(r); for (let y = -n; y <= n; y++) for (let x = -n; x <= n; x++) if (x * x + y * y <= r * r) p.push([x, y]); return p; };
const shaken = (length, angle) => Array.from({ length: 2 * length + 1 }, (_, i) => [Math.round((i / 2 - length / 2) * Math.cos(angle)), Math.round((i / 2 - length / 2) * Math.sin(angle))]);
// Mã QR 41 ô, cạnh 205 điểm ảnh: mỗi ô rộng 5 điểm.
const blurry = async points => blur(await photo(205, 700, 600), points), isCard = t => t === TEXT;
test('đọc QR bị mờ do lệch nét', async () => assert.equal(await findQr(await blurry(outOfFocus(5)), readBarcodes, isCard), TEXT));
test('đọc QR bị mờ do rung tay', async () => assert.equal(await findQr(await blurry(shaken(11, .4)), readBarcodes, isCard), TEXT));

const timesBlurry = async (gray, accept) => { let n = 0; await findQr(gray, readBarcodes, accept, { onBlur: () => n++, budget: 200 }); return n; };
test('báo một lần khi phải khử mờ', async () => assert.equal(await timesBlurry(await blurry(outOfFocus(5)), isCard), 1));
test('đọc được ngay thì không khử mờ', async () => assert.equal(await timesBlurry(await photo(400), isCard), 0));
test('QR khác đọc được rõ ràng thì không khử mờ', async () => assert.equal(await timesBlurry(await photo(400), () => false), 0));
test('ảnh nét nhưng không có QR thì không khử mờ', async () => {
  const gray = { data: new Uint8ClampedArray(700 * 600).fill(205), width: 700, height: 600 }; let seed = 7;
  const cells = Array.from({ length: 41 * 41 }, () => (seed = seed * 48271 % 2147483647) % 2);
  for (let y = 0; y < 205; y++) for (let x = 0; x < 205; x++) gray.data[(y + 200) * 700 + x + 250] = cells[(y / 5 | 0) * 41 + (x / 5 | 0)] ? 205 : 60;
  assert.equal(await timesBlurry(gray, isCard), 0);
});
test('mờ quá mức thì trả về null, hết giờ thì không thử thêm', async () => {
  const gray = await blurry(outOfFocus(12)), scans = async budget => {
    let n = 0;
    assert.equal(await findQr(gray, (...a) => (n++, readBarcodes(...a)), () => true, { budget }), null);
    return n;
  };
  assert.ok(await scans(0) < await scans(300));
});
