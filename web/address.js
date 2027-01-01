// Gợi ý tỉnh/thành, phường/xã theo danh mục trong file, từ địa chỉ in trên thẻ.
import OLD from './wards.js';

// Tỉnh cũ -> tỉnh mới theo sắp xếp 34 tỉnh, thành từ 01/07/2025.
export const MERGED = {
  'Hà Giang': 'Tuyên Quang', 'Yên Bái': 'Lào Cai', 'Bắc Kạn': 'Thái Nguyên', 'Vĩnh Phúc': 'Phú Thọ', 'Hòa Bình': 'Phú Thọ',
  'Bắc Giang': 'Bắc Ninh', 'Thái Bình': 'Hưng Yên', 'Hải Dương': 'Hải Phòng', 'Hà Nam': 'Ninh Bình', 'Nam Định': 'Ninh Bình',
  'Quảng Bình': 'Quảng Trị', 'Quảng Nam': 'Đà Nẵng', 'Kon Tum': 'Quảng Ngãi', 'Bình Định': 'Gia Lai', 'Ninh Thuận': 'Khánh Hòa',
  'Đắk Nông': 'Lâm Đồng', 'Bình Thuận': 'Lâm Đồng', 'Phú Yên': 'Đắk Lắk', 'Bà Rịa - Vũng Tàu': 'Hồ Chí Minh', 'Bình Dương': 'Hồ Chí Minh',
  'Bình Phước': 'Đồng Nai', 'Long An': 'Tây Ninh', 'Sóc Trăng': 'Cần Thơ', 'Hậu Giang': 'Cần Thơ', 'Bến Tre': 'Vĩnh Long', 'Trà Vinh': 'Vĩnh Long',
  'Tiền Giang': 'Đồng Tháp', 'Bạc Liêu': 'Cà Mau', 'Kiên Giang': 'An Giang',
};
const WARD = /^(?:xã|xẫ|phường|thị trấn|đặc khu|tt\.?|p\.|x\.)\s*/i;
const DISTRICT = /^(?:huyện|quận|thị xã|thành phố|tp\.?|tx\.?|q\.|h\.)\s*/i;
const DETAIL = /\d|^(?:ấp|thôn|tổ|số|khu|xóm|bản|buôn|đường|khóm|ngõ|hẻm|làng)\s/i;

// Tên tỉnh: bỏ hết dấu, vì Đắk/Đắc/Đăk đều gặp. Không có hai tỉnh nào trùng nhau khi bỏ dấu.
export const provinceKey = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd')
  .replace(/^\s*(?:tinh|thanh pho|tp\.?)\s*/, '').replace(/[^a-z]/g, '')
  .replace(/^thuathienhue$/, 'hue').replace(/^(?:hcm|saigon)$/, 'hochiminh').replace(/^dac(?=lac|nong)/, 'dak').replace(/^daklac$/, 'daklak');
const TO_NEW = Object.fromEntries(Object.entries(MERGED).map(([a, b]) => [provinceKey(a), provinceKey(b)]));

// Tên xã: giữ nguyên dấu, chỉ bỏ qua khác biệt vị trí dấu thanh (Hoà = Hòa) và số 0 đứng đầu (Phường 05 = Phường 5).
const TONES = /[\u0300\u0301\u0303\u0309\u0323]/g;
export const wardKey = s => s.normalize('NFC').trim().replace(WARD, '').normalize('NFD').toLowerCase().split(/[^\p{L}\p{M}\d]+/u).filter(Boolean)
  .map(w => w.replace(TONES, '').replace(/^0+(?=\d)/, '') + (w.match(TONES) || []).join('')).join(' ').normalize('NFD');
// Một huyện có thể có cả thị trấn lẫn xã cùng tên, nhập về hai xã mới khác nhau. Rỗng nếu không ghi loại.
export const typedKey = s => { const t = s.normalize('NFC').trim().match(/^(?:(xã|x\.)|(phường|p\.)|(thị trấn|tt))/i); return t ? `${t[1] ? 'x' : t[2] ? 'p' : 't'}:${wardKey(s)}` : ''; };
export const districtKey = s => wardKey(s.normalize('NFC').trim().replace(DISTRICT, ''));

// Bảng xã cũ của một tỉnh: huyện -> xã -> các xã mới. Chỉ bung ra khi cần.
const opened = {};
function oldWards(province) {
  return opened[province] ??= new Map((OLD[province] || '').split('\n').filter(Boolean).map(line => {
    const [district, ...groups] = line.split('|');
    return [district.normalize('NFD'), new Map(groups.flatMap(g => { const [to, from] = g.split('='); return from.normalize('NFD').split(',').map(w => [w, to.split('+')]); }))];
  }));
}

const wardIn = (district, name) => district.get(typedKey(name)) || district.get(wardKey(name));

// merged: thẻ in địa chỉ cũ nên đã đổi sang địa chỉ sau sáp nhập. choices: các xã mới có thể đúng, khi không chắc là xã nào.
// issued: ngày cấp thẻ (ddmmyyyy), nếu biết.
export function suggestAddress(text, lists, issued = '') {
  const none = { province: '', ward: '', detail: '', merged: false, choices: [] }, parts = (text || '').normalize('NFC').split(',').map(s => s.trim()).filter(Boolean);
  if (!parts.length) return none;
  const key = provinceKey(parts.pop()), province = lists.provinces.find(p => provinceKey(p.name) === (TO_NEW[key] || key));
  if (!province) return none;
  const n = parts.length, last = parts[n - 1] || '', all = lists.wards[province.code], moved = !!TO_NEW[key];
  const result = (ward, at, merged, choices = []) => ({ province: province.value, ward, detail: parts.slice(0, Math.max(0, at)).join(', '), merged, choices });
  const convert = (names, at) => {
    const found = all.filter(w => names.includes(w.name));
    return result(found.length === 1 ? found[0].value : '', at, true, found.length > 1 ? found.map(w => w.name) : []);
  };
  const same = moved || DISTRICT.test(last) ? [] : all.filter(w => wardKey(w.name) === wardKey(last)), current = same.length === 1 ? same[0].value : '';
  // Thẻ cấp từ 01/07/2025 in địa chỉ 2 cấp. Nhiều xã mới trùng tên huyện cũ, nên phải xét trước khi tra huyện.
  if (current && issued.slice(4) + issued.slice(2, 4) >= '202507') return result(current, n - 1, false);

  const old = oldWards(key), district = n > 1 && !WARD.test(last) && old.get(districtKey(last));
  const names = district && wardIn(district, parts[n - 2]);
  if (names) return convert(names, n - 2);
  if (current) return result(current, n - 1, false);

  let at = parts.findLastIndex(p => WARD.test(p));
  if (at < 0) {
    if (n >= 3 || district || n > 1 && DISTRICT.test(last)) at = n - 2; // chi tiết, xã, huyện
    else at = n === 2 && DETAIL.test(parts[0]) ? 1 : 0;                 // chi tiết, xã  |  xã, huyện
  }
  // Không rõ huyện: chỉ đổi khi mọi xã cũ cùng tên trong tỉnh đều về một xã mới. Rõ huyện mà huyện không có xã đó thì để người dùng chọn.
  const anywhere = district || !n ? [] : [...new Set([...old.values()].flatMap(d => wardIn(d, parts[at]) || []))];
  return anywhere.length === 1 ? convert(anywhere, at) : result('', at, moved || !!district || DISTRICT.test(last));
}
