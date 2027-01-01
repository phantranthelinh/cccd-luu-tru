// Khi có 2 ảnh: hiểu từng mặt của thẻ, xem có phải cùng một người không, rồi ghép thành một khách.
import { parseOcr, agree, fromId } from './core.js';

const plain = s => (s || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toUpperCase();
const pad = n => String(n).padStart(2, '0');
// Số kiểm tra của dòng mã trên giấy tờ (ICAO 9303): trọng số 7, 3, 1; dấu < tính là 0.
const checkDigit = s => [...s].reduce((n, c, i) => n + (/\d/.test(c) ? +c : 0) * [7, 3, 1][i % 3], 0) % 10;

// Ba dòng mã IDVNM… ở mặt sau. Chỉ nhận phần nào khớp số kiểm tra.
// tail: 9 số cuối của số CCCD; 3 số đầu chỉ được số kiểm tra chung ở cuối dòng 2 bảo đảm.
function readMrz(text) {
  const lines = text.normalize('NFC').split('\n').map(l => l.replace(/[\s.,]/g, ''));
  const digits = lines.map(l => plain(l.replace(/[óé]/gi, '6')).replace(/[OQ]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8'));
  const out = { tail: '', id: '', dob: '', gender: '', name: '' };
  const a = digits.map(l => l.match(/(\d{9})(\d)(\d{3})\1\D*(\d)?/)).find(m => m && checkDigit(m[1]) === +m[2]);
  const at = digits.findIndex(l => /\d{7}[MF]\d{7}VN/.test(l)), b = at < 0 ? null : digits[at].match(/(\d{6})(\d)([MF])(\d{6})(\d)VN\D*(\d)?/);
  if (a) out.tail = a[1];
  if (a && b && a[4] && b[6] && checkDigit(`${a[1]}${a[2]}${a[3]}${a[1]}<<${a[4]}${b[1]}${b[2]}${b[4]}${b[5]}`) === +b[6]) out.id = a[3] + a[1];
  if (a && b && checkDigit(b[1]) === +b[2]) {
    const { year, gender } = fromId('000' + a[1]), [, mm, dd] = b[1].match(/../g);
    if (year % 100 === +b[1].slice(0, 2)) out.dob = `${dd}/${mm}/${year}`;
    if (gender[0] === b[3]) out.gender = gender;
  }
  const name = at < 0 ? '' : lines[at + 1] || '';
  if (/^[A-Z]+<[A-Z<]+$/.test(name)) out.name = name.replace(/<+/g, ' ').trim();
  return out;
}

const isBack = t => /(\d{9})\d{4}\1/.test(t) || /MINISTRY|PUBLIC SEC|PLACE OF B|DANG KY KHAI/.test(plain(t));
const isFront = t => /IDENTIFICATION\s*NU|DINH DANH CA NHAN|CITIZEN|CONG DAN/.test(plain(t));

// Nơi cư trú ở mặt sau là các dòng nằm trên "Nơi đăng ký khai sinh".
function backAddress(text) {
  const lines = text.normalize('NFC').split('\n').map(s => s.trim()).filter(Boolean);
  const end = lines.findIndex(l => /PLACE OF B|KHAI SINH/.test(plain(l))), home = lines.findIndex(l => /RESID|CU TRU/.test(plain(l)));
  const clean = s => s.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, '');
  const hasProvince = s => /,[^,\d]*\p{L}{2}[^,\d]*$/u.test(s) && !/,\s*(?:đường|phố|tổ|thôn|ấp|khu|xóm)\s[^,]*$/i.test(s);
  const full = home < 0 || home >= end ? '' : [lines[home].replace(/^.*(?:resid\p{L}*|cư trú)\s*[:;.`-]?\s*/iu, ''), ...lines.slice(home + 1, end)].map(clean).filter(Boolean).join(', ');
  // Nhãn bị nhòe hoặc các dòng bị đọc lộn thứ tự: chỉ lấy dòng có tên tỉnh.
  return hasProvince(full) ? full : lines.slice(0, Math.max(0, end)).map(clean).findLast(hasProvince) || '';
}

// texts: chữ nhận dạng được từ cùng một ảnh, đọc nhiều lần.
export function readSide(texts) {
  const back = texts.some(isBack), front = !back && texts.some(isFront);
  if (back) {
    const reads = texts.map(readMrz), first = k => reads.map(r => r[k]).find(Boolean) || '';
    return { side: 'back', name: first('name'), dob: first('dob'), gender: first('gender'), id: first('id'), address: texts.map(backAddress).find(Boolean) || '', tail: first('tail') };
  }
  // Mặt trước: ngày đầu tiên in trên thẻ luôn là ngày sinh.
  const reads = texts.map(t => ({ ...parseOcr(t), dob: (t.match(/\d{2}\/\d{2}\/\d{4}/) || [''])[0] }));
  const g = front ? reads.reduce(agree) : { name: '', dob: '', gender: '', id: '', address: '' };
  return { side: front ? 'front' : '', ...g, tail: g.id.slice(3) };
}

// same: trùng (kể cả dính chữ thừa), some: trùng một phần, diff: khác hẳn, '': không đủ để so.
function compareNames(a, b) {
  const [x, y] = [a, b].map(s => plain(s).split(/[^A-Z]+/).filter(Boolean)).sort((p, q) => p.length - q.length);
  if (!x.length) return '';
  if (x.length > 1 && ` ${y.join(' ')} `.includes(` ${x.join(' ')} `)) return 'same';
  return x.some(w => y.includes(w)) ? 'some' : 'diff';
}

// Hai ảnh có thể là hai mặt của một thẻ không (chưa xét là của ai).
export function canPair(a, b) {
  const kind = g => g.source === 'qr' ? 'qr' : g.side;
  return !!kind(a) && !!kind(b) && kind(a) !== kind(b);
}

// true: cùng người, false: hai người, null: chưa đủ căn cứ nên phải hỏi.
export function samePerson(a, b) {
  const ta = a.id?.slice(3) || a.tail, tb = b.id?.slice(3) || b.tail, name = compareNames(a.name, b.name);
  if (a.id && b.id ? a.id === b.id : ta && ta === tb) return true;
  if (ta && tb) return name === 'same' ? null : false;
  const dob = a.dob && b.dob ? a.dob === b.dob : null;
  if (name === 'same') return dob === false ? null : true;
  return name === 'diff' && !dob || dob === false ? false : null;
}

export function combine(a, b) {
  for (const g of [a, b]) if (g.source === 'qr') return g;
  const [front, back] = a.side === 'back' ? [b, a] : [a, b], pick = k => front[k] && back[k] && front[k] !== back[k] ? '' : front[k] || back[k] || '';
  const id = pick('id'), clash = !id && (front.id || back.id);
  return { name: front.side === 'front' ? front.name : '', dob: pick('dob'), gender: clash ? '' : pick('gender'), id, address: back.address || front.address, source: 'two' };
}
