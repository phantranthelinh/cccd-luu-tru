// Gợi ý tỉnh/thành, phường/xã theo danh mục trong file, từ địa chỉ in trên thẻ.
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
const DISTRICT = /^(?:huyện|quận|thị xã|thành phố|tp\.?|q\.|h\.)\s*/i;
const DETAIL = /\d|^(?:ấp|thôn|tổ|số|khu|xóm|bản|buôn|đường|khóm|ngõ|hẻm|làng)\s/i;

// Tên tỉnh: bỏ hết dấu, vì Đắk/Đắc/Đăk đều gặp. Không có hai tỉnh nào trùng nhau khi bỏ dấu.
const provinceKey = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd')
  .replace(/^\s*(?:tinh|thanh pho|tp\.?)\s*/, '').replace(/[^a-z]/g, '')
  .replace(/^thuathienhue$/, 'hue').replace(/^(?:hcm|saigon)$/, 'hochiminh').replace(/^dac(?=lac|nong)/, 'dak').replace(/^daklac$/, 'daklak');
const TO_NEW = Object.fromEntries(Object.entries(MERGED).map(([a, b]) => [provinceKey(a), provinceKey(b)]));

// Tên xã: giữ nguyên dấu, chỉ bỏ qua khác biệt vị trí dấu thanh (Hoà = Hòa).
const TONES = /[\u0300\u0301\u0303\u0309\u0323]/g;
export const wardKey = s => s.normalize('NFC').trim().replace(WARD, '').normalize('NFD').toLowerCase().split(/[^\p{L}\p{M}\d]+/u).filter(Boolean)
  .map(w => w.replace(TONES, '') + (w.match(TONES) || []).join('')).join(' ');

export function suggestAddress(text, lists) {
  const none = { province: '', ward: '', detail: '' }, parts = (text || '').normalize('NFC').split(',').map(s => s.trim()).filter(Boolean);
  if (!parts.length) return none;
  const key = provinceKey(parts.pop()), province = lists.provinces.find(p => provinceKey(p.name) === (TO_NEW[key] || key));
  if (!province) return none;
  const n = parts.length;
  let at = parts.findLastIndex(p => WARD.test(p));
  if (at < 0) {
    if (n > 1 && DISTRICT.test(parts[n - 1])) at = n - 2;
    else if (n >= 3) at = n - 2;                        // chi tiết, xã, huyện
    else at = n === 2 && DETAIL.test(parts[0]) ? 1 : 0; // chi tiết, xã  |  xã, huyện
  }
  const want = n ? wardKey(parts[at]) : '', found = want ? lists.wards[province.code].filter(w => wardKey(w.name) === want) : [];
  return { province: province.value, ward: found.length === 1 ? found[0].value : '', detail: parts.slice(0, Math.max(0, at)).join(', ') };
}
