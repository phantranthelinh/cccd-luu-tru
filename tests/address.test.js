import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { makeWorkbook } from '../web/workbook.js';
import { suggestAddress, MERGED } from '../web/address.js';
import OLD from '../web/wards.js';

const lists = makeWorkbook({ unzipSync, zipSync, strFromU8, strToU8 }).lists(new Uint8Array(fs.readFileSync(new URL('./fixtures/mau.xlsx', import.meta.url))));
const at = t => suggestAddress(t, lists);

test('đọc đủ danh mục tỉnh và phường xã từ file', () => {
  assert.equal(lists.provinces.length, 34);
  assert.equal(Object.values(lists.wards).flat().length, 3323);
  assert.ok(lists.provinces.every(p => lists.wards[p.code].length));
});
test('bảng sáp nhập: mọi tỉnh mới đều có trong danh mục, đủ 29 tỉnh cũ', () => {
  assert.equal(Object.keys(MERGED).length, 29);
  for (const old of Object.keys(MERGED)) assert.ok(at('Xã Không Có, ' + old).province, old);
});
test('thẻ cũ: đổi sang tỉnh mới, xã mới và báo là đã đổi', () => {
  assert.deepEqual(at('Ấp Mẫu, Xã Vĩnh Phú Đông, Phước Long, Bạc Liêu'), { province: '823 - Cà Mau', ward: '823931867 - Xã Phước Long', detail: 'Ấp Mẫu', merged: true, choices: [] });
  assert.equal(at('Ấp Mẫu, Vĩnh Phú Đông, Phước Long, Bạc Liêu').ward, '823931867 - Xã Phước Long'); // thẻ không ghi chữ Xã, Huyện
  assert.equal(at('Vĩnh Phú Đông, Phước Long, Bạc Liêu').detail, '');
});
test('xã và thị trấn cùng tên trong một huyện đổi về hai xã khác nhau', () => {
  assert.match(at('Thị trấn Phước Long, Phước Long, Bạc Liêu').ward, /Xã Phước Long$/);
  assert.match(at('Xã Phước Long, Huyện Phước Long, Tỉnh Bạc Liêu').ward, /Xã Vĩnh Phước$/);
  const g = at('Ấp Mẫu, Phước Long, Phước Long, Bạc Liêu');
  assert.equal(g.ward, ''); assert.deepEqual(g.choices.toSorted(), ['Xã Phước Long', 'Xã Vĩnh Phước']);
});
test('xã cũ bị chia: không tự chọn, đưa ra các xã có thể đúng', () => {
  const g = at('Xã Đông Hưng, Cái Nước, Cà Mau');
  assert.equal(g.ward, ''); assert.equal(g.merged, true); assert.deepEqual(g.choices.toSorted(), ['Xã Cái Nước', 'Xã Tân Hưng']);
});
test('xã đã nhập từ đợt trước 2025 vẫn đổi được', () => {
  assert.match(at('Xã Châu Sơn, Huyện Ba Vì, Hà Nội').ward, /Xã Cổ Đô$/);
});
test('tên huyện cũ trùng tên xã mới: thẻ cấp từ 01/07/2025 thì hiểu là xã mới', () => {
  const t = 'Tân Lập, Đan Phượng, Hà Nội';
  assert.equal(at(t).merged, true);
  assert.deepEqual(suggestAddress(t, lists, '15082025'), { ...at('Xã Đan Phượng, Hà Nội'), detail: 'Tân Lập' });
  assert.deepEqual(suggestAddress(t, lists, '30062025'), at(t));
  assert.match(at('Ấp Mẫu, Cái Nước, Cà Mau').ward, /Xã Cái Nước$/);
});
test('rõ huyện nhưng huyện không có xã đó thì không lấy xã cùng tên ở nơi khác', () => {
  assert.equal(at('Xã Phú Lương, Huyện Ba Vì, Hà Nội').ward, '');
});
test('mọi xã trong bảng đều có trong danh mục, mọi xã mới đều có xã cũ', () => {
  const names = new Set(Object.values(lists.wards).flat().map(w => w.name)), seen = new Set();
  assert.equal(Object.keys(OLD).length, 63);
  for (const [p, text] of Object.entries(OLD)) for (const line of text.split('\n')) for (const g of line.split('|').slice(1)) for (const to of g.split('=')[0].split('+')) { assert.ok(names.has(to), p + ' ' + to); seen.add(to); }
  assert.deepEqual([...names].filter(x => !seen.has(x)).filter(x => !/test/.test(x)), []);
});
test('thẻ mới 2 cấp có địa chỉ chi tiết', () => {
  assert.deepEqual(at('Số 5 Đường Mẫu, Phú Lương, Hà Nội'), { province: '101 - TP. Hà Nội', ward: '101909568 - Phường Phú Lương', detail: 'Số 5 Đường Mẫu', merged: false, choices: [] });
});
test('địa chỉ chi tiết có nhiều phần', () => {
  assert.equal(at('Số 5, Tổ 2, Phường Phú Lương, Thành phố Hà Nội').detail, 'Số 5, Tổ 2');
});
test('phường đánh số đổi sang tên mới, số 0 đứng đầu không ảnh hưởng', () => {
  assert.deepEqual(at('Tổ 1, Phường 5, Quận 3, TP. Hồ Chí Minh'), { province: '701 - TP. Hồ Chí Minh', ward: at('Phường Bàn Cờ, Hồ Chí Minh').ward, detail: 'Tổ 1', merged: true, choices: [] });
  assert.equal(at('Tổ 1, Phường 05, Quận 03, TP. Hồ Chí Minh').ward, at('Tổ 1, Phường 5, Quận 3, TP. Hồ Chí Minh').ward);
});
test('khác cách đặt dấu (Hoà/Hòa) và dấu tách rời vẫn khớp, khác dấu thanh thì không', () => {
  assert.equal(at('Xã Hoà Lạc, Hà Nội').ward, '101909988 - Xã Hòa Lạc');
  assert.equal(at('Phú Lương, Hà Nội'.normalize('NFD')).ward, '101909568 - Phường Phú Lương');
  assert.equal(at('Phú Lượng, Hà Nội').ward, '');
});
test('không nhận ra tỉnh thì không đoán', () => {
  for (const t of ['', 'abc', 'Ấp Mẫu, Xã Mẫu, Huyện Mẫu, Tỉnh Mẫu']) assert.deepEqual(at(t), { province: '', ward: '', detail: '', merged: false, choices: [] });
});
