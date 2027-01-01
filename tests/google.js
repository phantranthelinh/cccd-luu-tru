// Google Sheet giả, chạy đúng đoạn mã web/google-sheet.txt để thử.
import fs from 'node:fs';
import vm from 'node:vm';
export function fakeGoogle() {
  const sheets = {};
  const make = () => {
    const rows = [], cell = (r, c) => (rows[r - 1] ??= Array(20).fill(''))[c - 1];
    const range = (r, c, h = 1, w = 1) => { const x = {
      setNumberFormat: () => x, setFontWeight: () => x, setFormula: f => { cell(r, c); rows[r - 1][c - 1] = f; return x; },
      setValues: v => { if (v.length !== h || v.some(l => l.length !== w)) throw new Error('sai kích thước'); v.forEach((l, i) => l.forEach((y, j) => { cell(r + i, c + j); rows[r + i - 1][c + j - 1] = y; })); return x; },
      getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => cell(r + i, c + j))) }; return x; };
    return { rows, getRange: (r, ...a) => typeof r === 'string' ? range(1, 1) : range(r, ...a), setFrozenRows() {}, hideColumns() {}, getLastRow: () => rows.length, deleteRow: r => rows.splice(r - 1, 1) };
  };
  const text = s => ({ body: s, setMimeType() { return this; } });
  const ctx = vm.createContext({
    SpreadsheetApp: { flush() {}, getActiveSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => sheets[n] = make() }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, ContentService: { createTextOutput: text, MimeType: { JSON: 'json' } },
  });
  vm.runInContext(fs.readFileSync(new URL('../web/google-sheet.txt', import.meta.url), 'utf8'), ctx);
  return { post: body => JSON.parse(ctx.doPost({ postData: { contents: body } }).body), rows: () => sheets.DS_KHACH?.rows || [] };
}
