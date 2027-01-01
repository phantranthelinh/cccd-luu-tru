import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSheet, validUrl, lockUrl, unlockUrl } from '../web/sheet.js';
import { fakeGoogle } from './google.js';

const URL1 = 'https://script.google.com/macros/s/AKfy_cb-1/exec';
const guest = (n, more) => ({ key: 'k' + n, name: 'KHÁCH ' + n, dob: '05/03/1991', gender: 'M - Nam', id: '00109100123' + n, room: 'P' + n, arrive: '01/01/2027', depart: '', province: '823 - Cà Mau', ward: '', detail: 'Ấp 1', ...more });
function setup(g = fakeGoogle(), saved) {
  let box = saved; const seen = [], net = { down: false, calls: 0 };
  const post = async (url, body) => { net.calls++; if (net.down) throw new TypeError('Failed to fetch'); return g.post(JSON.stringify(body)); };
  const s = makeSheet({ post, load: () => box, save: v => { box = structuredClone(v); }, show: x => seen.push(x) });
  return { s, g, net, last: () => seen.at(-1), box: () => box };
}

test('chưa kết nối thì không gửi gì', async () => { const { s, net, last } = setup(); await s.put(guest(1)); assert.equal(net.calls, 0); assert.equal(last().state, 'off'); });
test('kết nối thì gửi luôn khách đang có trong danh sách', async () => {
  const { s, g, last } = setup(); await s.connect(URL1, [guest(1), guest(2)]);
  assert.deepEqual(g.rows().slice(1).map(r => [r[1], r[7], r[15]]), [['KHÁCH 1', '001091001231', 'P1'], ['KHÁCH 2', '001091001232', 'P2']]); assert.equal(last().state, 'ok');
});
test('dòng ghi ra đúng thứ tự cột của file mẫu', async () => {
  const { s, g } = setup(); await s.connect(URL1, [guest(1, { depart: '03/01/2027' })]);
  assert.equal(g.rows()[0][14], 'NGÀY ĐI DỰ KIẾN');
  assert.deepEqual(g.rows()[1].slice(1, 17), ['KHÁCH 1', '05/03/1991', 'M - Nam', 'VNM - Viet Nam', '1 - Thẻ CCCD', '', '001091001231', '', '1 - Thường trú', '823 - Cà Mau', '', 'Ấp 1', '01/01/2027', '03/01/2027', 'P1', '1 - Du lịch']);
});
test('sửa khách thì sửa đúng dòng, giữ ghi chú tự điền', async () => {
  const { s, g } = setup(); await s.connect(URL1, [guest(1), guest(2)]); g.rows()[1][18] = 'ghi chú'; await s.put(guest(1, { room: '9' }));
  assert.equal(g.rows().length, 3); assert.deepEqual([g.rows()[1][15], g.rows()[1][18]], ['9', 'ghi chú']);
});
test('xóa khách thì xóa đúng dòng, hoàn tác thì ghi lại', async () => {
  const { s, g } = setup(); await s.connect(URL1, [guest(1), guest(2)]); await s.del('k1'); assert.deepEqual(g.rows().slice(1).map(r => r[1]), ['KHÁCH 2']);
  await s.put(guest(1)); assert.equal(g.rows().length, 3);
});
test('mất mạng thì giữ lại, tải lại trang vẫn gửi tiếp, không ghi hai lần', async () => {
  const a = setup(); await a.s.connect(URL1, []); a.net.down = true; await a.s.put(guest(1)); await a.s.put(guest(1, { room: '7' }));
  assert.deepEqual([a.last().state, a.last().pending], ['failed', 1]);
  const b = setup(a.g, a.box()); await b.s.flush(); await b.s.flush(); assert.deepEqual(a.g.rows().slice(1).map(r => r[15]), ['7']); assert.equal(b.last().pending, 0);
});
test('thêm khách trong lúc đang gửi vẫn được gửi', async () => {
  const { s, g } = setup(); await s.connect(URL1, []); await Promise.all([s.put(guest(1)), s.put(guest(2)), s.del('k1')]); assert.deepEqual(g.rows().slice(1).map(r => r[1]), ['KHÁCH 2']);
});
test('đường dẫn sai hoặc không tới được thì không kết nối', async () => {
  const { s, net } = setup(); await assert.rejects(s.connect('https://docs.google.com/spreadsheets/d/1/edit', []), /\/exec/);
  net.down = true; await assert.rejects(s.connect(URL1, []), /Bất kỳ ai/); assert.equal(s.url(), '');
  for (const bad of ['http://script.google.com/macros/s/a/exec', 'https://script.google.com/macros/s/a/dev', 'https://xau.com/macros/s/a/exec']) assert.equal(validUrl(bad), '');
  assert.ok(validUrl('  https://script.google.com/a/macros/congty.vn/s/AKx/exec ')); 
});
test('chữ gửi vào không thành công thức', async () => { const { s, g } = setup(); await s.connect(URL1, [guest(1, { detail: '=IMPORTXML("x")' })]); assert.equal(g.rows()[1][12], 'IMPORTXML("x")'); });
test('mật khẩu đúng mới mở được đường dẫn', async () => {
  const lock = await lockUrl('mật khẩu dài của tôi', URL1); assert.ok(!JSON.stringify(lock).includes('AKfy'));
  assert.equal(await unlockUrl('mật khẩu dài của tôi', lock), URL1); assert.equal(await unlockUrl('sai', lock), '');
  assert.equal(await unlockUrl('mật khẩu dài của tôi'.normalize('NFD'), lock), URL1);
});
