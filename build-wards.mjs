// Tạo web/wards.js: bảng xã cũ -> xã mới sau sắp xếp từ 01/07/2025. Chạy lại khi đổi file mẫu hoặc có dữ liệu mới: node build-wards.mjs
import fs from 'node:fs';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { makeWorkbook } from './web/workbook.js';
import { provinceKey, wardKey, districtKey, typedKey } from './web/address.js';

// Nguồn chính đủ xã có trước 01/07/2025. Nguồn bù có thêm xã đã nhập ở các đợt trước đó, thẻ cấp mấy năm trước vẫn in tên này.
const MAIN = 'https://raw.githubusercontent.com/tranngocminhhieu/vietnamadminunits/17a7ca236e2c6f17ea9a9180eb914309b0648f68/data/interim/convert_legacy_2025_simple.csv';
const MORE = 'https://raw.githubusercontent.com/Dorabot-io/sap-nhap-2025/9a89430af417136569bd89010806bb3ebf024041/data/tat-ca.csv';

function csv(text) {
  const [head, ...rows] = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean)
    .map(l => [...l.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m => m[1]?.replace(/""/g, '"') ?? m[2]));
  return rows.map(r => Object.fromEntries(head.map((k, i) => [k, r[i]])));
}
async function load(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Không tải được ${url}: ${res.status}`);
  return csv(await res.text());
}
const [main, more] = await Promise.all([load(MAIN), load(MORE)]);
const rows = [...main.map(r => [r.province, r.district, r.ward, r.newProvince, r.newWard]), ...more.map(r => [r.tinh_cu, r.huyen_cu, r.xa_cu, r.tinh_moi, r.xa_moi])];

// Nối theo tên chứ không theo mã: gần 100 mã xã trong file mẫu khác mã của nguồn dữ liệu.
const lists = makeWorkbook({ unzipSync, zipSync, strFromU8, strToU8 }).lists(new Uint8Array(fs.readFileSync('tests/fixtures/mau.xlsx')));
const plain = s => wardKey(s).normalize('NFD').replace(/\p{M}/gu, '');
const known = new Map();
function target(province, ward) {
  const id = `${province}|${ward}`;
  if (!known.has(id)) known.set(id, lookup(province, ward));
  return known.get(id);
}
function lookup(province, ward) {
  const p = lists.provinces.find(x => provinceKey(x.name) === provinceKey(province)), all = lists.wards[p?.code] || [];
  for (const key of [s => s.normalize('NFC').toLowerCase(), wardKey, plain]) { // plain: file mẫu gõ sai dấu một xã
    const found = all.filter(w => key(w.name) === key(ward));
    if (found.length === 1) return found[0].name;
  }
  throw new Error(`Không có trong danh mục của file mẫu: ${ward}, ${province}`);
}

const tree = {};
for (const [p, d, w, np, nw] of rows) for (const key of [wardKey(w), typedKey(w)]) (((tree[provinceKey(p)] ??= {})[districtKey(d)] ??= {})[key] ??= new Set()).add(target(np, nw));
// Chỉ giữ khóa có loại (x:, p:, t:) khi nó cho kết quả khác khóa chỉ có tên.
for (const wards of Object.values(tree).flatMap(Object.values)) for (const k of Object.keys(wards)) if (k[1] === ':' && wards[k].size === wards[k.slice(2)].size) delete wards[k];
const lines = Object.entries(tree).map(([p, districts]) => `  ${p}: ${JSON.stringify(Object.entries(districts).map(([d, wards]) => {
  const groups = {};
  for (const [w, to] of Object.entries(wards)) (groups[[...to].sort().join('+')] ??= []).push(w);
  return [d, ...Object.entries(groups).map(([to, from]) => `${to}=${from.join(',')}`)].join('|');
}).join('\n').normalize('NFC'))},`);
fs.writeFileSync('web/wards.js', `// Tạo bằng build-wards.mjs, không sửa tay. Mỗi tỉnh cũ: mỗi dòng một huyện cũ, rồi các nhóm "xã mới+xã mới=xã cũ,xã cũ".
// x: p: t: là xã, phường, thị trấn, chỉ ghi khi trong huyện có hai nơi cùng tên.
// Nguồn: vietnamadminunits, Copyright (c) 2025 Tran Ngoc Minh Hieu, giấy phép MIT (github.com/tranngocminhhieu/vietnamadminunits);
// Dorabot (dorabot.io/dia-chi/sap-nhap), chép từ nghị quyết của Ủy ban Thường vụ Quốc hội, CC BY 4.0. Đã gộp và rút gọn.
export default {
${lines.join('\n')}
};
`);
const all = Object.values(tree).flatMap(d => Object.values(d)).flatMap(w => Object.entries(w)).filter(([k]) => k[1] !== ':').map(e => e[1]);
console.log(`${Object.keys(tree).length} tỉnh cũ, ${all.length} xã cũ, ${all.filter(s => s.size > 1).length} xã có nhiều xã mới`);
