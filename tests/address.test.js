import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { makeWorkbook } from '../web/workbook.js';
import { suggestAddress, MERGED } from '../web/address.js';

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
test('thẻ cũ đủ 4 cấp: đổi sang tỉnh mới, tìm xã cùng tên', () => {
  assert.deepEqual(at('Ấp Mẫu, Xã Phước Long, Phước Long, Bạc Liêu'), { province: '823 - Cà Mau', ward: '823931867 - Xã Phước Long', detail: 'Ấp Mẫu' });
});
test('thẻ không ghi chữ Xã, Huyện', () => {
  assert.deepEqual(at('Ấp Mẫu, Phước Long, Phước Long, Bạc Liêu').ward, '823931867 - Xã Phước Long');
});
test('thẻ mới 2 cấp có địa chỉ chi tiết', () => {
  assert.deepEqual(at('Số 5 Đường Mẫu, Phú Lương, Hà Nội'), { province: '101 - TP. Hà Nội', ward: '101909568 - Phường Phú Lương', detail: 'Số 5 Đường Mẫu' });
});
test('địa chỉ chi tiết có nhiều phần', () => {
  assert.equal(at('Số 5, Tổ 2, Phường Phú Lương, Thành phố Hà Nội').detail, 'Số 5, Tổ 2');
});
test('xã cũ không còn tên thì để trống cho người dùng chọn', () => {
  assert.deepEqual(at('Tổ 1, Phường 5, Quận 3, TP. Hồ Chí Minh'), { province: '701 - TP. Hồ Chí Minh', ward: '', detail: 'Tổ 1' });
});
test('khác cách đặt dấu (Hoà/Hòa) và dấu tách rời vẫn khớp, khác dấu thanh thì không', () => {
  assert.equal(at('Xã Hoà Lạc, Hà Nội').ward, '101909988 - Xã Hòa Lạc');
  assert.equal(at('Phú Lương, Hà Nội'.normalize('NFD')).ward, '101909568 - Phường Phú Lương');
  assert.equal(at('Phú Lượng, Hà Nội').ward, '');
});
test('không nhận ra tỉnh thì không đoán', () => {
  for (const t of ['', 'abc', 'Ấp Mẫu, Xã Mẫu, Huyện Mẫu, Tỉnh Mẫu']) assert.deepEqual(at(t), { province: '', ward: '', detail: '' });
});
