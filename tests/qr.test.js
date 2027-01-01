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
