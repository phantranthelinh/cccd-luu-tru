import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQr, parseOcr, agree, check, normalizeGuest, todayInBangkok, toPicker, fromPicker } from '../web/core.js';

const QR = '001190001234|012345678|Trần Thị Mẫu|05031990|Nữ|Số 1, Phường Mẫu, Hà Nội|01012022';

test('đọc nội dung QR thành thông tin khách', () => {
  assert.deepEqual(parseQr(QR), { name: 'TRẦN THỊ MẪU', dob: '05/03/1990', gender: 'F - Nữ', id: '001190001234', address: 'Số 1, Phường Mẫu, Hà Nội', issued: '01012022' });
});
test('QR không có số CMND cũ vẫn đọc được', () => {
  assert.equal(parseQr('001090001234||Lê Văn Mẫu|05031990|Nam|Hà Nội|01012022').gender, 'M - Nam');
});
test('dấu tiếng Việt dạng tách rời được ghép lại', () => {
  const g = parseQr(QR.replace('Trần Thị Mẫu', 'Trần Thị Mẫu'.normalize('NFD')));
  assert.equal(g.name, 'TRẦN THỊ MẪU'.normalize('NFC'));
});
test('QR không phải CCCD thì trả về null', () => {
  for (const t of ['', 'https://example.com', '123|456', 'abc|def|ghi|jkl|mno']) assert.equal(parseQr(t), null);
});

const OCR = `Citizen ldentity Card
sé/x»: 001190001234
Họ và tên / Fullname:

TRẦN THỊ MẪU <C
Ngày sinh / Date of birth; 05/03/1990
Nơi thường trú / Place ofresidence: Ấp Mẫu

Phước Long, Phước Long, Bạc Liêu
Có giá trị đến 05/03/2030`;
test('nhận dạng chữ lấy được số, tên, ngày sinh; giới tính suy từ số', () => {
  assert.deepEqual(parseOcr(OCR), { name: 'TRẦN THỊ MẪU', dob: '05/03/1990', gender: 'F - Nữ', id: '001190001234', address: 'Ấp Mẫu, Phước Long, Phước Long, Bạc Liêu' });
});
test('không lấy nhầm ngày hết hạn làm ngày sinh', () => {
  assert.equal(parseOcr('Số: 001190001234\nCó giá trị đến 05/03/2030').dob, '');
});
test('không đọc được gì thì các ô trống', () => {
  assert.deepEqual(parseOcr('#### ???'), { name: '', dob: '', gender: '', id: '', address: '' });
});

const ok = { name: 'TRẦN THỊ MẪU', dob: '05/03/1990', gender: 'F - Nữ', id: '001190001234', arrive: '31/12/2026', depart: '', room: '205A', province: '101 - TP. Hà Nội', ward: '', detail: 'Số 1' };
test('thông tin khớp thì không báo gì', () => assert.deepEqual(check(ok), { errors: {}, warnings: [] }));
test('thiếu hoặc sai định dạng là lỗi của đúng ô đó', () => {
  const e = check({ name: '', dob: '31/02/1990', gender: '', id: '00119000123', arrive: '31/02/2026', room: ' ' }).errors;
  assert.deepEqual(Object.keys(e).sort(), ['arrive', 'dob', 'gender', 'id', 'name', 'room']);
});
test('năm sinh lệch với số CCCD thì cảnh báo', () => {
  assert.match(check({ ...ok, dob: '05/03/1991' }).warnings.join(), /năm sinh/i);
});
test('giới tính lệch với số CCCD thì cảnh báo', () => {
  assert.match(check({ ...ok, gender: 'M - Nam' }).warnings.join(), /giới tính/i);
});
test('người sinh sau năm 2000 được hiểu đúng', () => {
  assert.deepEqual(check({ name: 'A B', dob: '01/01/2005', gender: 'M - Nam', id: '001205001234', arrive: '31/12/2026', room: '1' }).warnings, []);
});
test('chuẩn hóa chữ gõ tay', () => {
  assert.deepEqual(normalizeGuest({ name: '  trần  thị mẫu ', dob: '5-3-1990', gender: 'F - Nữ', id: '001 190 001 234', arrive: '31.12.2026', room: ' 205A ', province: '101 - TP. Hà Nội', ward: '', detail: ' Số  1 ' }), ok);
});

const card = { name: ok.name, dob: ok.dob, gender: ok.gender, id: ok.id, address: 'Ấp Mẫu, Cà Mau' };
test('hai lần nhận dạng giống nhau thì giữ kết quả', () => assert.deepEqual(agree(card, { ...card }), card));
test('hai lần đọc số CCCD khác nhau thì để trống số và giới tính suy từ số', () => {
  assert.deepEqual(agree(card, { ...card, id: '001190001334' }), { ...card, id: '', gender: '' });
});
test('hai lần đọc ngày sinh khác nhau thì để trống ngày sinh', () => assert.equal(agree(card, { ...card, dob: '05/08/1990' }).dob, ''));
test('tên chỉ đọc được một lần thì vẫn gợi ý để người dùng sửa', () => assert.equal(agree({ ...card, name: '' }, card).name, card.name));

test('ngày đến mặc định theo giờ Bangkok, không theo giờ của máy', () => {
  assert.equal(todayInBangkok(new Date('2026-12-31T16:59:59Z')), '31/12/2026');
  assert.equal(todayInBangkok(new Date('2026-12-31T17:00:00Z')), '01/01/2027');
});
test('ngày đến ở tương lai vẫn hợp lệ', () => assert.deepEqual(check({ ...ok, arrive: '01/01/2099' }).errors, {}));
test('số phòng/khoa là bắt buộc', () => assert.deepEqual(Object.keys(check({ ...ok, room: '' }).errors), ['room']));
test('địa chỉ không bắt buộc', () => assert.deepEqual(check({ ...ok, province: '', ward: '', detail: '' }).errors, {}));

test('ngày đi dự kiến không bắt buộc, nhưng đã điền thì phải đúng và không trước ngày đến', () => {
  const g = depart => check(normalizeGuest({ name: 'Khách Mẫu', dob: '05/03/1991', gender: 'M - Nam', id: '001091001234', room: '1', arrive: '01/01/2027', depart })).errors.depart;
  for (const ok of ['', undefined, '1/1/2027', '03/01/2027']) assert.equal(g(ok), undefined);
  assert.match(g('31/02/2027'), /chưa đúng/); assert.match(g('31/12/2026'), /trước ngày đến/);
  assert.equal(normalizeGuest({ depart: '3-1-2027' }).depart, '03/01/2027');
});
test('ô chọn ngày: đổi qua lại giữa ngày/tháng/năm và năm-tháng-ngày', () => {
  assert.equal(toPicker('05/03/1991'), '1991-03-05'); assert.equal(fromPicker('1991-03-05'), '05/03/1991');
  for (const t of ['', undefined, '31/02/1990', '32/13/1990', '05/03']) assert.equal(toPicker(t), '', t);
  assert.equal(fromPicker(''), '');
});
