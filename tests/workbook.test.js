import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { makeWorkbook } from '../web/workbook.js';

const wb = makeWorkbook({ unzipSync, zipSync, strFromU8, strToU8 });
const template = () => new Uint8Array(fs.readFileSync(new URL('./fixtures/mau.xlsx', import.meta.url)));
const person = (n) => ({ name: `KHÁCH MẪU <${n}> & CO`, dob: '05/03/1990', gender: 'F - Nữ', id: String(1190000000 + n).padStart(12, '0'), arrive: '01/01/2027', depart: '03/01/2027', room: `P${n}`, province: '823 - Cà Mau', ward: '823931867 - Xã Phước Long', detail: `Ấp ${n}` });
const many = (n) => Array.from({ length: n }, (_, i) => person(i));
const SHEET = 'xl/worksheets/sheet1.xml', STR = 'xl/sharedStrings.xml';

test('ghi khách vào dòng trống đầu tiên, số CCCD giữ số 0 ở đầu', () => {
  const out = wb.read(wb.fill(template(), [person(1)]));
  assert.deepEqual(out, [{ row: 5, ...person(1) }]);
});
test('giữ nguyên các giá trị mặc định của dòng', () => {
  const c = wb.cells(wb.fill(template(), [person(1)]), 5);
  assert.equal(c.A, '1'); assert.equal(c.E, 'VNM - Viet Nam'); assert.equal(c.F, '1 - Thẻ CCCD');
  assert.equal(c.J, '1 - Thường trú'); assert.equal(c.Q, '1 - Du lịch');
});
test('ghi tiếp không đè lên khách đã có', () => {
  const once = wb.fill(template(), [person(1), person(2)]);
  assert.deepEqual(wb.read(wb.fill(once, [person(3)])).map(x => [x.row, x.id]),
    [[5, person(1).id], [6, person(2).id], [7, person(3).id]]);
});
test('quá 72 khách thì dòng mới có STT và giá trị mặc định', () => {
  const out = wb.fill(template(), many(75)), c = wb.cells(out, 79);
  assert.equal(wb.read(out).length, 75);
  assert.equal(c.A, '75'); assert.equal(c.E, 'VNM - Viet Nam'); assert.equal(c.F, '1 - Thẻ CCCD'); assert.equal(c.Q, '1 - Du lịch');
});
test('vượt quá dòng cuối có sẵn trong file vẫn ghi được', () => {
  const out = wb.fill(template(), many(230));
  assert.equal(wb.read(out).length, 230);
  assert.equal(wb.cells(out, 234).A, '230');
});
test('chỉ sheet khách và bảng chữ thay đổi, phần còn lại của file y nguyên', () => {
  const a = unzipSync(template()), b = unzipSync(wb.fill(template(), [person(1)]));
  assert.deepEqual(Object.keys(b), Object.keys(a));
  for (const k of Object.keys(a)) if (k !== SHEET && k !== STR) assert.deepEqual(b[k], a[k], k);
  const tail = s => strFromU8(s).split('</sheetData>')[1], head = s => strFromU8(s).split('<sheetData>')[0];
  assert.equal(tail(b[SHEET]), tail(a[SHEET])); assert.equal(head(b[SHEET]), head(a[SHEET]));
});
test('file mẫu không có khách thì danh sách rỗng', () => assert.deepEqual(wb.read(template()), []));
test('file không đúng mẫu thì báo lỗi dễ hiểu', () => {
  assert.throws(() => wb.read(new Uint8Array([1, 2, 3])), /không phải file Excel/i);
  const z = unzipSync(template());
  z['xl/workbook.xml'] = strToU8(strFromU8(z['xl/workbook.xml']).replace('DS_KHACH_VIET_NAM_LUU_TRU', 'KHAC'));
  assert.throws(() => wb.read(zipSync(z)), /DS_KHACH_VIET_NAM_LUU_TRU/);
});

test('ô ngày đến có định dạng chữ như cột, không lấy màu của dòng mẫu', () => {
  const xml = strFromU8(unzipSync(wb.fill(template(), many(2)))[SHEET]);
  for (const r of [5, 6]) assert.match(xml, new RegExp(`<c r="N${r}" s="9" t="s">`));
  assert.match(xml, /<c r="N4" s="11"/);
});

test('ngày đi dự kiến ghi vào cột O dạng chữ, để trống thì không ghi', () => {
  const out = wb.fill(template(), [person(1), { ...person(2), depart: '' }, { ...person(3), depart: undefined }]);
  assert.equal(wb.cells(out, 5).O, '03/01/2027');
  for (const r of [6, 7]) assert.ok(!wb.cells(out, r).O);
  assert.match(strFromU8(unzipSync(out)[SHEET]), /<c r="O5" s="9" t="s">/);
});

test('số phòng ghi vào cột P, để trống thì không ghi', () => {
  const out = wb.fill(template(), [{ ...person(1), room: '0205' }, { ...person(2), room: '' }]);
  assert.equal(wb.cells(out, 5).P, '0205'); assert.equal(wb.cells(out, 6).P, '');
});

test('địa chỉ ghi vào cột K, L, M đúng giá trị trong danh mục', () => {
  const c = wb.cells(wb.fill(template(), [person(1)]), 5);
  assert.deepEqual([c.K, c.L, c.M], ['823 - Cà Mau', '823931867 - Xã Phước Long', 'Ấp 1']);
});
