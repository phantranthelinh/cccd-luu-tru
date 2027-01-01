import test from 'node:test';
import assert from 'node:assert/strict';
import { search } from '../web/pick.js';

const list = (...labels) => labels.map(label => ({ label }));
const find = (items, text) => search(items, text).map(i => i.label);
const provinces = list('Bắc Ninh', 'Cà Mau', 'Đà Nẵng', 'Đắk Lắk', 'Hải Phòng', 'Ninh Bình', 'TP. Hà Nội', 'TP. Hồ Chí Minh');
const wards = list('Hà Đông (phường)', 'Hạ Bằng (xã)', 'Hòa Lạc (xã)', 'Phú Lương (phường)', 'Phương Liệt (phường)', 'Xuân Mai (xã)', 'Yên Hòa (phường)');

test('chưa gõ gì thì hiện đủ danh sách, giữ nguyên thứ tự', () => {
  assert.deepEqual(search(provinces, ''), provinces); assert.deepEqual(search(provinces, '  '), provinces);
});
test('gõ không dấu, chữ hoa, chữ đ, dấu tách rời đều tìm được', () => {
  assert.deepEqual(find(provinces, 'da nang'), ['Đà Nẵng']);
  assert.deepEqual(find(provinces, 'ĐẮK'), ['Đắk Lắk']);
  assert.deepEqual(find(provinces, 'Cà Mau'.normalize('NFD')), ['Cà Mau']);
  assert.deepEqual(find(wards, 'hoà lạc'), ['Hòa Lạc (xã)']);
});
test('tên bắt đầu bằng chữ đang gõ đứng trước', () => {
  assert.deepEqual(find(provinces, 'ninh'), ['Ninh Bình', 'Bắc Ninh']);
  assert.deepEqual(find(wards, 'hoa'), ['Hòa Lạc (xã)', 'Yên Hòa (phường)']);
  assert.deepEqual(find(list('Tăng Nhơn Phú (phường)', 'Tân Bình (phường)'), 'tan'), ['Tân Bình (phường)', 'Tăng Nhơn Phú (phường)']);
  assert.equal(find(wards, 'hạ')[0], 'Hạ Bằng (xã)');
  assert.equal(find(wards, 'phuong')[0], 'Phương Liệt (phường)');
});
test('gõ liền, gõ tắt, có hay không có chữ TP', () => {
  for (const t of ['hanoi', 'hn', 'tp hn', 'TP. Hà Nội', 'thành phố hà nội']) assert.deepEqual(find(provinces, t), ['TP. Hà Nội'], t);
  for (const t of ['hcm', 'tphcm', 'tp.hcm', 'ho chi']) assert.deepEqual(find(provinces, t), ['TP. Hồ Chí Minh'], t);
});
test('gõ cả chữ phường, xã ở trước tên', () => {
  assert.deepEqual(find(wards, 'phường phú lương'), ['Phú Lương (phường)']);
  assert.deepEqual(find(wards, 'xa xuan mai'), ['Xuân Mai (xã)']);
});
test('không có thì trả về rỗng', () => assert.deepEqual(find(provinces, 'xyz'), []));
