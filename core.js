// Hiểu nội dung thẻ: từ chuỗi QR, từ chữ nhận dạng, và kiểm tra thông tin trước khi lưu.
const pad = n => String(n).padStart(2, '0');
const cleanName = s => s.normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleUpperCase('vi');
const FEMALE = 'F - Nữ', MALE = 'M - Nam';

// Chữ số thứ 4 của số CCCD: chẵn là nam, lẻ là nữ; cứ hai số là một thế kỷ, bắt đầu từ 19xx.
export function fromId(id) {
  const c = +id[3];
  return { gender: c % 2 ? FEMALE : MALE, year: 1900 + Math.floor(c / 2) * 100 + +id.slice(4, 6) };
}

// QR trên thẻ: số CCCD|số CMND cũ|họ tên|ddmmyyyy|giới tính|địa chỉ|ngày cấp
export function parseQr(text) {
  const p = (text || '').split('|').map(s => s.trim());
  if (p.length < 5 || !/^\d{12}$/.test(p[0]) || !/^\d{8}$/.test(p[3]) || !p[2]) return null;
  const sex = p[4].normalize('NFC').toLowerCase();
  return {
    name: cleanName(p[2]),
    dob: `${p[3].slice(0, 2)}/${p[3].slice(2, 4)}/${p[3].slice(4)}`,
    gender: sex === 'nam' ? MALE : sex === 'nữ' ? FEMALE : '',
    id: p[0],
    address: (p[5] || '').normalize('NFC'),
    issued: /^\d{8}$/.test(p[6]) ? p[6] : '',
  };
}

export function parseOcr(text) {
  const lines = text.normalize('NFC').split('\n').map(s => s.trim()).filter(Boolean);
  const id = (text.match(/(?<!\d)0\d{11}(?!\d)/) || [''])[0];
  const born = lines.findIndex(l => /sinh|birth/i.test(l));
  const date = born < 0 ? null : lines.slice(born, born + 2).join(' ').match(/(\d{2})\/(\d{2})\/(\d{4})/);
  const label = lines.findIndex(l => /full\s*name|họ và tên/i.test(l));
  let name = '';
  for (const l of label < 0 ? [] : lines.slice(label + 1, label + 4)) {
    const m = l.match(/\p{Lu}{2,}(?: \p{Lu}+)+/u);
    if (m) { name = m[0]; break; }
  }
  // Nơi thường trú: phần sau nhãn và dòng kế tiếp.
  const home = lines.findIndex(l => /th[ưu][ờởơ]ng tr[úu]|residence/i.test(l));
  const address = home < 0 ? '' : [lines[home].replace(/^.*(?:residence|tr[úu])\s*[:;.]?\s*/i, ''), lines[home + 1] || '']
    .map(s => s.trim()).filter(s => /\p{L}{2}/u.test(s) && !/\d{2}\/\d{2}\/\d{4}|giá trị/.test(s)).join(', ');
  return { name, dob: date ? date[0] : '', gender: id ? fromId(id).gender : '', id, address };
}

function cleanDate(s) {
  const t = (s || '').trim(), d = t.match(/^(\d{1,2})[\/\-. ](\d{1,2})[\/\-. ](\d{4})$/) || t.match(/^(\d{2})(\d{2})(\d{4})$/);
  return d ? `${pad(d[1])}/${pad(d[2])}/${d[3]}` : t;
}

export function normalizeGuest(g) {
  return {
    name: cleanName(g.name || ''),
    dob: cleanDate(g.dob),
    gender: g.gender || '',
    id: (g.id || '').replace(/[\s.]/g, ''),
    arrive: cleanDate(g.arrive),
    depart: cleanDate(g.depart),
    room: (g.room || '').trim(),
    province: g.province || '',
    ward: g.province ? g.ward || '' : '',
    detail: (g.detail || '').replace(/\s+/g, ' ').trim(),
  };
}

function parseDate(s) {
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const d = new Date(+m[3], +m[2] - 1, +m[1]);
  return d.getMonth() === +m[2] - 1 && d.getDate() === +m[1] && +m[3] >= 1900 ? d : null;
}

// Ô chọn ngày của trình duyệt dùng dạng năm-tháng-ngày, còn danh sách và file Excel dùng ngày/tháng/năm. Ngày không có thật thì thành rỗng.
export const toPicker = s => { const t = cleanDate(s); return parseDate(t) ? t.split('/').reverse().join('-') : ''; };
export const fromPicker = s => (s || '').split('-').reverse().join('/');

// errors: chưa lưu được. warnings: lưu được nhưng cần nhìn lại thẻ.
export function check(g) {
  const errors = {}, warnings = [], born = parseDate(g.dob), arrive = parseDate(g.arrive), depart = parseDate(g.depart || '');
  if (!arrive) errors.arrive = 'Chưa nhập đủ ngày đến';
  if (g.depart && !depart) errors.depart = 'Ngày đi chưa đúng';
  else if (depart && arrive && depart < arrive) errors.depart = 'Ngày đi không được trước ngày đến';
  if (!g.name) errors.name = 'Chưa có họ tên';
  else if (/\d/.test(g.name)) errors.name = 'Họ tên không được có chữ số';
  if (!born) errors.dob = 'Chưa nhập đủ ngày sinh';
  else if (born > new Date()) errors.dob = 'Ngày sinh đang ở tương lai';
  if (!g.room?.trim()) errors.room = 'Chưa nhập số phòng/khoa';
  if (!g.gender) errors.gender = 'Chưa chọn giới tính';
  if (!/^\d{12}$/.test(g.id)) errors.id = `Số CCCD phải đủ 12 chữ số (đang có ${g.id.length})`;
  else {
    const t = fromId(g.id);
    if (born && born.getFullYear() !== t.year) warnings.push(`Số CCCD này ứng với năm sinh ${t.year}, không khớp ngày sinh.`);
    if (g.gender && g.gender !== t.gender) warnings.push(`Số CCCD này ứng với giới tính ${t.gender.slice(4)}, không khớp giới tính đã chọn.`);
  }
  return { errors, warnings };
}

// Nhận dạng chữ có thể sai chữ số mà vẫn trông hợp lệ, nên số và ngày sinh chỉ được giữ khi hai lần đọc giống nhau.
export function agree(a, b) {
  const id = a.id === b.id ? a.id : '';
  return { name: a.name || b.name, dob: a.dob === b.dob ? a.dob : '', gender: id ? a.gender : '', id, address: a.address || b.address };
}

// Bangkok là UTC+7 quanh năm, nên cộng 7 giờ rồi đọc theo giờ UTC là đúng trên mọi máy.
export function todayInBangkok(now = new Date()) {
  const d = new Date(now.getTime() + 7 * 3600e3);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}
