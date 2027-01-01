// Sửa thẳng XML bên trong file .xlsx để mọi thứ khác của mẫu (định dạng, danh sách chọn, sheet) giữ nguyên.
const SHEET_NAME = 'DS_KHACH_VIET_NAM_LUU_TRU', FIRST = 5;
const ROW = /<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g, CELL = /<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g;
const attr = (tag, name) => (tag.match(new RegExp(`^<\\w+\\b[^>]*?\\s${name}="([^"]*)"`)) || [])[1];
const colNo = ref => [...ref.replace(/\d+/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => String.fromCodePoint(parseInt(n, x ? 16 : 10))).replace(/&amp;/g, '&');
const texts = xml => unesc([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map(m => m[1] || '').join(''));

export function makeWorkbook({ unzipSync, zipSync, strFromU8, strToU8 }) {
  function open(bytes, sheetName = SHEET_NAME) {
    let zip;
    try { zip = unzipSync(bytes); } catch { zip = {}; }
    if (!zip['xl/workbook.xml']) throw new Error('Đây không phải file Excel .xlsx.');
    const text = n => strFromU8(zip[n]);
    const sheet = (text('xl/workbook.xml').match(/<sheet\b[^>]*>/g) || []).find(t => attr(t, 'name') === sheetName);
    if (!sheet) throw new Error(`File không có sheet ${sheetName}. Hãy chọn đúng file danh sách lưu trú.`);
    const rel = text('xl/_rels/workbook.xml.rels').match(/<Relationship\b[^>]*>/g).find(t => attr(t, 'Id') === attr(sheet, 'r:id'));
    const target = attr(rel, 'Target'), path = target.startsWith('/') ? target.slice(1) : 'xl/' + target;
    const xml = text(path), m = xml.match(/<sheetData>([\s\S]*?)<\/sheetData>/);
    if (!m || !zip['xl/sharedStrings.xml']) throw new Error('Sheet danh sách khách đang trống, không đúng mẫu.');
    const strings = text('xl/sharedStrings.xml');
    const list = [...strings.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map(s => texts(s[1] || ''));
    const rows = new Map((m[1].match(ROW) || []).map(r => [+attr(r, 'r'), r]));
    return { zip, path, xml, body: m[1], strings, list, rows };
  }
  const cellOf = (row, ref) => ((row || '').match(CELL) || []).find(c => attr(c, 'r') === ref);
  function valueOf(b, cell) {
    if (!cell) return '';
    const t = attr(cell, 't');
    if (t === 'inlineStr') return texts(cell);
    const v = (cell.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
    return v === undefined ? '' : t === 's' ? b.list[+v] ?? '' : unesc(v);
  }
  const val = (b, col, r) => valueOf(b, cellOf(b.rows.get(r), col + r)).trim();

  function put(b, col, r, type, value) {
    const ref = col + r, row = b.rows.get(r), old = cellOf(row, ref);
    // Ô chưa có: theo ô phía trên (trừ dòng mẫu tô màu), nếu không thì theo định dạng của cột.
    const above = r > FIRST && cellOf(b.rows.get(r - 1), col + (r - 1)), n = colNo(ref);
    const column = (b.xml.match(/<col\b[^>]*>/g) || []).find(c => +attr(c, 'min') <= n && n <= +attr(c, 'max'));
    const style = attr(old || above || column || '<c/>', old || above ? 's' : 'style');
    const cell = `<c r="${ref}"${style ? ` s="${style}"` : ''}${type ? ` t="${type}"` : ''}><v>${value}</v></c>`;
    if (old) return b.rows.set(r, row.replace(old, () => cell));
    const openTag = row.match(/^<row\b[^>]*?(?=\/?>)/)[0].replace(/\sspans="[^"]*"/, ''), cells = row.match(CELL) || [];
    const at = cells.findIndex(c => colNo(attr(c, 'r')) > colNo(ref));
    cells.splice(at < 0 ? cells.length : at, 0, cell);
    b.rows.set(r, `${openTag}>${cells.join('')}</row>`);
  }

  function read(bytes, b = open(bytes)) {
    return [...b.rows.keys()].filter(r => r >= FIRST && (val(b, 'B', r) || val(b, 'H', r))).sort((x, y) => x - y)
      .map(r => ({ row: r, name: val(b, 'B', r), dob: val(b, 'C', r), gender: val(b, 'D', r), id: val(b, 'H', r), arrive: val(b, 'N', r), depart: val(b, 'O', r), room: val(b, 'P', r), province: val(b, 'K', r), ward: val(b, 'L', r), detail: val(b, 'M', r) }));
  }

  function fill(bytes, guests) {
    const b = open(bytes), added = [];
    const text = (col, r, s) => {
      let i = b.list.indexOf(s);
      if (i < 0) { i = b.list.push(s) - 1; added.push(`<si><t>${esc(s)}</t></si>`); }
      put(b, col, r, 's', i);
    };
    let r = FIRST;
    for (const g of guests) {
      while (val(b, 'B', r) || val(b, 'H', r)) r++;
      if (!b.rows.has(r)) b.rows.set(r, `<row r="${r}"></row>`);
      if (!val(b, 'A', r)) put(b, 'A', r, '', r - FIRST + 1);
      for (const [col, std] of [['E', 'VNM - Viet Nam'], ['F', '1 - Thẻ CCCD'], ['J'], ['Q']]) {
        const v = val(b, col, r) || std || (r > FIRST ? val(b, col, r - 1) : '');
        if (v && !val(b, col, r)) text(col, r, v);
      }
      text('B', r, g.name); text('C', r, g.dob); text('D', r, g.gender); text('H', r, g.id);
      if (g.arrive) text('N', r, g.arrive);
      for (const [col, v] of [['O', g.depart], ['P', g.room], ['K', g.province], ['L', g.ward], ['M', g.detail]]) if (v) text(col, r, v);
    }
    const body = [...b.rows.entries()].sort((x, y) => x[0] - y[0]).map(e => e[1]).join('');
    b.zip[b.path] = strToU8(b.xml.replace(b.body, () => body));
    b.zip['xl/sharedStrings.xml'] = strToU8(b.strings
      .replace(/<sst\b[^>]*>/, t => t.replace(/\s(?:count|uniqueCount)="\d+"/g, '')).replace('</sst>', () => added.join('') + '</sst>'));
    return zipSync(b.zip, { level: 6 });
  }

  function cells(bytes, r) {
    const b = open(bytes);
    return Object.fromEntries((b.rows.get(r).match(CELL) || []).map(c => [attr(c, 'r').replace(/\d+/, ''), valueOf(b, c)]));
  }
  // Danh mục tỉnh và phường/xã lấy ngay trong file, để giá trị ghi ra luôn đúng với file đó.
  function lists(bytes) {
    const p = open(bytes, 'TINH_THANH'), w = open(bytes, 'PHUONG_XA'), wards = {};
    const split = s => s.slice(s.indexOf(' - ') + 3).normalize('NFC').trim();
    const provinces = [...p.rows.keys()].filter(r => r > 1 && val(p, 'C', r))
      .map(r => ({ code: val(p, 'A', r), value: val(p, 'C', r), name: split(val(p, 'C', r)).replace(/^TP\.\s*/, '') }));
    for (const r of w.rows.keys()) if (r > 1 && val(w, 'D', r)) (wards[val(w, 'C', r)] ??= []).push({ value: val(w, 'D', r), name: split(val(w, 'D', r)) });
    return { provinces, wards };
  }
  return { read, fill, cells, lists };
}
