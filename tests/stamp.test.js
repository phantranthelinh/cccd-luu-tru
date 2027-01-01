import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { stamped } from '../stamp.mjs';
test('mã phiên bản trong index.html khớp với các file (nếu lỗi: chạy npm run stamp)', () => {
  const html = fs.readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  assert.match(html, /app\.js\?v=\w{8}"/); assert.match(html, /"\.\/lock\.js":"\.\/lock\.js\?v=\w{8}"/); assert.equal(stamped(html), html);
});
