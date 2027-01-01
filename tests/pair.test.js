import test from 'node:test';
import assert from 'node:assert/strict';
import { readSide, canPair, samePerson, combine } from '../web/pair.js';
import { parseQr } from '../web/core.js';

// Người mẫu: số 001190001234, sinh 05/03/1990, nữ. Dòng mã mặt sau có số kiểm tra đúng chuẩn.
const FRONT = `CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
IDENTITY CARD m®m
Số định danh cá nhân /Personal identification number-
001190001234
Ho, chữ đệm và tên khai sinh / Full name
TRẦN THỊ MẪU
Ngày, tháng, năm sinh / Date of bírth;
Giới tính/ Sex:
05/03/1990
Quốc tịch / Vat/onality
Việt Nam`;
const MRZ = `IDVNM1900012342001190001234<<3
9003059F3003057VNM<<<<<<<<<<<6
TRAN<<THI<MAU<<<<<<<<<<<<<<<<<`;
const BACK = `Nơi cư trú / Place of residence: Số 1, Tổ 2
Phường Mẫu, Hà Nội
Nơi đăng ký khai sinh / Place of birth:
Xã Khác, Huyện Khác, Nam Định
Ngày, tháng, năm cấp / Date of issue
29/12/2024
Ngày, tháng, năm hết hạn /Date of expiry
05/03/2030
BỘ CÔNG AN/MINISTRY OF PUBLIC SECURITY
${MRZ}`;
const front = readSide([FRONT, FRONT]), back = readSide([BACK, BACK]);
const qr = { ...parseQr('001190001234||Trần Thị Mẫu|05031990|Nữ|Số 1, Tổ 2, Phường Mẫu, Hà Nội|29122024||||'), source: 'qr' };

test('mặt trước thẻ mới: đọc được số, tên, ngày sinh, giới tính', () => {
  assert.deepEqual(front, { side: 'front', name: 'TRẦN THỊ MẪU', dob: '05/03/1990', gender: 'F - Nữ', id: '001190001234', address: '', tail: '190001234' });
});
test('mặt trước: hai lần đọc khác số hay ngày sinh thì để trống ô đó', () => {
  const g = readSide([FRONT, FRONT.replace('001190001234', '001190001284').replace('05/03/1990', '05/08/1990')]);
  assert.deepEqual([g.id, g.dob, g.gender], ['', '', '']);
});
test('mặt sau: lấy nơi cư trú, không lấy nơi khai sinh hay ngày cấp', () => {
  assert.equal(back.side, 'back');
  assert.equal(back.address, 'Số 1, Tổ 2, Phường Mẫu, Hà Nội');
});
test('mặt sau: nhãn nơi cư trú bị nhòe thì vẫn lấy dòng xã, huyện, tỉnh nằm trên nơi khai sinh', () => {
  assert.equal(readSide([BACK.replace('Nơi cư trú / Place of residence: Số 1, Tổ 2', '2 /eecenes: Số 1').replace('Phường Mẫu, Hà Nội', '“Phường Mẫu, Hà Nội ,')]).address, 'Phường Mẫu, Hà Nội');
});
test('mặt sau: dòng số nhà bị đọc ra sau dòng tỉnh thì vẫn lấy dòng có tỉnh', () => {
  for (const label of ['2 /eecenes: 121, Đường A4', 'Place of residence: 121, Đường Lê Lợi'])
    assert.equal(readSide([BACK.replace('Nơi cư trú / Place of residence: Số 1, Tổ 2\nPhường Mẫu, Hà Nội', '- Phường Mẫu, Hà Nội\n' + label)]).address, 'Phường Mẫu, Hà Nội');
});
test('mặt sau: dòng mã đúng số kiểm tra thì cho số, ngày sinh, giới tính, tên không dấu', () => {
  assert.deepEqual([back.id, back.dob, back.gender, back.name], ['001190001234', '05/03/1990', 'F - Nữ', 'TRAN THI MAU']);
});
test('mặt sau: dòng mã bị đọc sai 3 số đầu thì không nhận số, vẫn nhớ 9 số cuối để đối chiếu', () => {
  const g = readSide([BACK.replace('2001190001234', '2007190001234')]);
  assert.deepEqual([g.id, g.tail], ['', '190001234']);
});
test('mặt sau: ngày sinh trong dòng mã sai số kiểm tra thì bỏ', () => {
  assert.equal(readSide([BACK.replace('9003059F', '9008059F')]).dob, '');
});
test('mặt sau: dòng mã lẫn chữ O, dấu cách và dấu thanh vẫn hiểu', () => {
  const g = readSide([BACK.replace('IDVNM1900012342001190001234', '1 DVNH19OOO12342OO119OOO1234').replace('9003059F', '9OO3059F').replace('<<<6', '<<<ó')]);
  assert.deepEqual([g.id, g.dob], ['001190001234', '05/03/1990']);
});
test('mặt sau: họ tên có nhiều dấu < bị đọc nhầm thành S vẫn bỏ được phần đuôi', () => {
  assert.equal(readSide([BACK.replace('TRAN<<THI<MAU<', 'TRANS<THI<MAU<')]).name, 'TRANS THI MAU');
});
test('mặt sau thẻ cũ có "Đặc điểm nhận dạng / Personal identification" không bị coi là mặt trước', () => {
  assert.equal(readSide([`Đặc điểm nhận dạng / Personal identification:\nSẹo chấm\n${MRZ}`]).side, 'back');
});
test('ảnh không phải thẻ thì không có mặt nào', () => assert.equal(readSide(['abc', '12']).side, ''));

test('chỉ ghép mặt trước với mặt sau, hoặc ảnh có QR với ảnh một mặt thẻ', () => {
  const blank = { side: '' };
  assert.deepEqual([canPair(front, back), canPair(back, front), canPair(qr, front), canPair(back, qr)], [true, true, true, true]);
  assert.deepEqual([canPair(front, front), canPair(back, back), canPair(qr, qr), canPair(qr, blank), canPair(front, blank), canPair(blank, blank)], [false, false, false, false, false, false]);
});
test('cùng số CCCD là cùng người', () => { assert.equal(samePerson(front, qr), true); assert.equal(samePerson(qr, back), true); });
test('chỉ khớp 9 số cuối cũng là cùng người', () => assert.equal(samePerson(front, { ...back, id: '' }), true));
test('khác số, khác tên là hai người', () => {
  assert.equal(samePerson(front, { ...qr, id: '001090005678', name: 'LÊ VĂN KHÁC', dob: '01/01/1990' }), false);
});
test('khác số nhưng trùng tên thì chưa chắc', () => assert.equal(samePerson(front, { ...qr, id: '001190001284' }), null));
test('không có số: so tên bỏ dấu, kể cả khi dính chữ thừa', () => {
  const noId = { ...front, id: '', tail: '', name: 'TRẦN THỊ MẪU SA' };
  assert.equal(samePerson(noId, qr), true);
  assert.equal(samePerson({ ...noId, dob: '01/01/1980' }, qr), null);
});
test('không có số, tên chỉ trùng một phần thì chưa chắc; khác hẳn thì là hai người', () => {
  const noId = { ...front, id: '', tail: '', dob: '' };
  assert.equal(samePerson({ ...noId, name: 'TRẦN THỊ HOA' }, qr), null);
  assert.equal(samePerson({ ...noId, name: 'LÊ VĂN KHÁC' }, qr), false);
});
test('không đọc được gì để so thì chưa chắc', () => assert.equal(samePerson({ side: 'front', name: '', dob: '', id: '', tail: '' }, qr), null));

test('ghép có QR: lấy nguyên theo QR, đưa ảnh nào trước cũng vậy', () => {
  assert.deepEqual(combine(front, qr), qr);
  assert.deepEqual(combine(qr, front), qr);
});
test('ghép không có QR: tên có dấu từ mặt trước, địa chỉ từ mặt sau', () => {
  for (const g of [combine(front, back), combine(back, front)])
    assert.deepEqual(g, { name: 'TRẦN THỊ MẪU', dob: '05/03/1990', gender: 'F - Nữ', id: '001190001234', address: back.address, source: 'two' });
});
test('ghép không có QR: ô mặt trước thiếu thì lấy từ dòng mã mặt sau, không lấy tên không dấu', () => {
  const g = combine({ ...front, id: '', dob: '', gender: '', name: '' }, back);
  assert.deepEqual([g.id, g.dob, g.gender, g.name], ['001190001234', '05/03/1990', 'F - Nữ', '']);
});
test('ghép không có QR: hai mặt ghi khác nhau thì để trống cho người dùng xem thẻ', () => {
  const g = combine({ ...front, dob: '05/08/1990', id: '001190001284' }, back);
  assert.deepEqual([g.id, g.dob, g.gender], ['', '', '']);
});
