import { parseQr, parseOcr, agree, check, normalizeGuest, todayInBangkok } from './core.js';
import { findQr } from './image.js';
import { makeWorkbook } from './workbook.js';
import { suggestAddress } from './address.js';

const $ = id => document.getElementById(id), FIELDS = ['name', 'dob', 'gender', 'id', 'room', 'arrive', 'province', 'ward', 'detail'], KEY = 'cccd-luu-tru-1';
const bytesOf = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
const toB64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
const workbook = makeWorkbook(fflate);

// own: file người dùng chọn để điền tiếp {name, data}; draft: khách đang xem lại.
let state = { guests: [], draft: null, own: null }, existing = [], lists = { provinces: [], wards: {} }, queue = [], busy = false, confirmed = '';
try { state = { ...state, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch {}
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch { return false; } };

const nameOf = v => (v || '').slice((v || '').indexOf(' - ') + 1).replace(/^-\s*/, '').trim();
function render() {
  const n = state.guests.length;
  $('base').textContent = state.own ? `Điền tiếp vào ${state.own.name}, đã có ${existing.length} khách` : 'Điền vào mẫu danh sách lưu trú trống';
  $('count').textContent = n ? `${n} khách chờ tải` : 'Chưa có khách nào';
  $('save').disabled = !n; $('clear').hidden = !n; $('blank').hidden = !state.own;
  $('guests').replaceChildren(...state.guests.map((g, i) => {
    const li = document.createElement('li'), box = document.createElement('div'), b = document.createElement('b'), s = document.createElement('span');
    b.textContent = g.name; s.textContent = `${g.dob} · ${g.gender.slice(4)} · ${g.id} · đến ${g.arrive}${g.room ? ` · phòng ${g.room}` : ''}`;
    const place = [g.detail, nameOf(g.ward), nameOf(g.province)].filter(Boolean).join(', ');
    if (place) s.textContent += ` · ${place}`; box.append(b, s);
    const button = (text, run) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = text; x.ariaLabel = `${text} ${g.name}`; x.onclick = run; return x; };
    li.append(box, button('Sửa', () => {
      if (state.draft) { $('status').textContent = 'Hãy thêm hoặc bỏ khách đang xem lại trước.'; return $('review').scrollIntoView({ block: 'start' }); }
      state.guests.splice(i, 1); review({ ...g, source: 'edit', original: g, at: i });
    }), button('Xóa', () => { state.guests.splice(i, 1); persist(); render(); }));
    return li;
  }));
}

// Danh sách chọn xếp theo tên; chữ "phường", "xã" đặt sau để dễ dò.
const byName = (a, b) => a.label.localeCompare(b.label, 'vi');
function options(select, first, items) { select.replaceChildren(new Option(first, ''), ...items.sort(byName).map(i => new Option(i.label, i.value))); }
function fillProvinces() { options($('province'), 'Chọn tỉnh/thành phố', lists.provinces.map(p => ({ value: p.value, label: p.name }))); }
function fillWards() {
  const p = lists.provinces.find(x => x.value === $('province').value);
  options($('ward'), p ? 'Chọn phường/xã' : 'Chọn tỉnh/thành phố trước', (p ? lists.wards[p.code] : []).map(w => {
    const m = w.name.match(/^(phường|xã|xẫ|đặc khu)\s+(.+)$/i); return { value: w.value, label: m ? `${m[2]} (${m[1].toLowerCase()})` : w.name };
  }));
  $('ward').disabled = !p;
}
function showPrinted(d) {
  $('printed').textContent = !d.address ? '' : `Trên thẻ: ${d.address}. ` + (!d.suggested?.province ? 'Không nhận ra tỉnh/thành, hãy chọn tay.'
    : !d.suggested.ward ? 'Không có phường/xã cùng tên trong danh mục mới, hãy chọn tay.' : 'Phường/xã được gợi ý theo tên, địa giới đã sáp nhập nên hãy xem lại.');
}

const SOURCE = {
  qr: 'Đọc từ mã QR trên thẻ.',
  ocr: 'Không đọc được mã QR nên phải nhận dạng chữ, dễ sai dấu họ tên và sai chữ số. Nên bấm Bỏ rồi chụp lại gần hơn. Nếu dùng kết quả này, hãy so từng ô với thẻ.',
  none: 'Không đọc được thẻ này. Hãy bấm Bỏ rồi chụp lại gần hơn, hoặc gõ tay.',
  edit: '', manual: '',
};
function review(draft, photo) {
  if (draft.source !== 'edit' && !draft.ownDate) draft = { ...draft, arrive: todayInBangkok() };
  if (draft.address && !draft.suggested) { const a = suggestAddress(draft.address, lists); draft = { ...draft, ...a, suggested: a, address: draft.source === 'ocr' && !a.province ? '' : draft.address }; }
  state.draft = draft; confirmed = ''; persist(); render();
  fillProvinces(); $('province').value = draft.province || ''; fillWards(); showPrinted(draft);
  for (const f of FIELDS) { $(f).value = draft[f] || ''; $(f).classList.remove('bad'); $('e-' + f).textContent = ''; }
  $('source').textContent = SOURCE[draft.source]; $('source').classList.toggle('careful', ['ocr', 'none'].includes(draft.source));
  if ($('photo').src) URL.revokeObjectURL($('photo').src);
  $('photo').hidden = !photo; if (photo) $('photo').src = photo; else $('photo').removeAttribute('src');
  $('review').hidden = false; showWarnings();
  $('review').scrollIntoView({ block: 'start' });
}
function closeReview() {
  state.draft = null; persist(); $('review').hidden = true; $('review').reset();
  if ($('photo').src) { URL.revokeObjectURL($('photo').src); $('photo').removeAttribute('src'); }
  render(); next();
}
const formValue = () => Object.fromEntries(FIELDS.map(f => [f, $(f).value]));
function warningsFor(g) {
  const w = check(g).warnings;
  if (g.id && state.guests.some(x => x.id === g.id)) w.push('Số CCCD này đã có trong danh sách.');
  const old = g.id && existing.find(x => x.id === g.id);
  if (old) w.push(`Số CCCD này đã có trong file, dòng ${old.row}.`);
  return w;
}
function showWarnings() {
  const w = warningsFor(normalizeGuest(formValue()));
  $('warnings').replaceChildren(...w.map(t => { const li = document.createElement('li'); li.textContent = t; return li; }));
  $('add').textContent = w.length && confirmed === w.join() ? 'Vẫn thêm' : 'Thêm vào danh sách';
  return w;
}

$('review').addEventListener('input', e => { if (e.target.id === 'province') fillWards(); state.draft = { ...state.draft, ...formValue(), ownDate: state.draft.ownDate || e.target.id === 'arrive' }; confirmed = ''; persist(); showWarnings(); });
$('review').addEventListener('submit', e => {
  e.preventDefault();
  if (state.draft.source !== 'edit' && !state.draft.ownDate) $('arrive').value = todayInBangkok(); // qua nửa đêm thì lấy ngày mới
  const g = normalizeGuest(formValue()), { errors } = check(g);
  for (const f of FIELDS) { $('e-' + f).textContent = errors[f] || ''; $(f).classList.toggle('bad', !!errors[f]); }
  if (Object.keys(errors).length) return $(FIELDS.find(f => errors[f])).focus();
  for (const f of FIELDS) $(f).value = g[f];
  const w = showWarnings();
  if (w.length && confirmed !== w.join()) { confirmed = w.join(); showWarnings(); return; }
  state.guests.splice(state.draft.at ?? state.guests.length, 0, g); $('saved').textContent = '';
  if (current) { added.set(current, g.id); current = ''; }
  $('status').textContent = `Đã thêm ${g.name}. Dán hoặc chụp khách tiếp theo.`;
  closeReview();
  if (!queue.length) {
    $('capture').scrollIntoView({ block: 'start' });
    if (matchMedia('(hover: hover)').matches) $('paste').focus({ preventScroll: true }); // điện thoại thì không, để khỏi bật bàn phím
  }
});
$('skip').onclick = () => {
  const d = state.draft;
  if (d?.source === 'edit') state.guests.splice(d.at, 0, d.original);
  current = ''; $('status').textContent = ''; closeReview();
};
$('manual').onclick = async () => { await listsReady; if (!state.draft) review({ source: 'manual' }); $('name').focus(); };

// ---- Đọc ảnh ----
let zxing;
const loadZxing = () => zxing ??= (async () => {
  const wasm = bytesOf((await import('./vendor/zxing-wasm.js')).default);
  await ZXingWASM.prepareZXingModule({ overrides: { wasmBinary: wasm.buffer }, fireImmediately: true });
  return ZXingWASM.readBarcodes;
})().catch(e => { zxing = null; throw e; });

async function draw(url) {
  const img = new Image(); img.src = url; await img.decode();
  const k = Math.min(1, 4000 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, c.width, c.height);
  return c;
}
function grayOf(c) {
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height), g = new Uint8ClampedArray(c.width * c.height);
  for (let i = 0; i < g.length; i++) g[i] = .299 * data[4 * i] + .587 * data[4 * i + 1] + .114 * data[4 * i + 2];
  return { data: g, width: c.width, height: c.height };
}
function loadScript(src) {
  return new Promise((ok, fail) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => fail(new Error('Không tải được ' + src)); document.head.append(s); });
}
let ocr;
const within = (ms, work) => new Promise((ok, fail) => { const t = setTimeout(() => fail(new Error('Quá thời gian nhận dạng chữ')), ms); work.then(ok, fail).finally(() => clearTimeout(t)); });
const loadOcr = () => ocr ??= (async () => {
  const at = f => new URL('vendor/' + f, document.baseURI).href;
  const [lang] = await Promise.all([import('./vendor/vie.js'), loadScript('vendor/tesseract.js')]);
  return Tesseract.createWorker([{ code: 'vie', data: bytesOf(lang.default) }], 1, { workerPath: at('tesseract-worker.js'), corePath: at('tesseract-core.js'), workerBlobURL: false, cacheMethod: 'none', errorHandler: e => console.error('OCR', e) });
})().catch(e => { ocr = null; throw e; });
async function readText(c) {
  const worker = await loadOcr(), reads = [];
  for (const long of [2800, 2100]) {
    const k = Math.min(3, long / Math.max(c.width, c.height)), big = document.createElement('canvas');
    big.width = c.width * k; big.height = c.height * k;
    const x = big.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, big.width, big.height);
    reads.push(parseOcr((await worker.recognize(big)).data.text));
  }
  return agree(...reads);
}

async function readCard(url) {
  const c = await draw(url);
  const text = await findQr(grayOf(c), await loadZxing(), t => !!parseQr(t));
  if (text) return { ...parseQr(text), source: 'qr' };
  $('status').textContent = 'Không thấy mã QR, đang nhận dạng chữ…';
  try { const g = await within(45000, readText(c)); return { ...g, source: g.id || g.name ? 'ocr' : 'none' }; }
  catch (e) { console.error(e); ocr = null; return { source: 'none' }; }
}
async function next() {
  if (busy || state.draft || !queue.length) return;
  busy = true;
  const { file, print } = queue.shift(), url = URL.createObjectURL(file);
  current = print;
  $('status').textContent = queue.length ? `Đang đọc ảnh, còn ${queue.length} ảnh nữa…` : 'Đang đọc ảnh…';
  await new Promise(r => setTimeout(r, 30));
  try { await listsReady; const g = await readCard(url); $('status').textContent = ''; busy = false; review(g, url); }
  catch (e) { console.error(e); URL.revokeObjectURL(url); busy = false; current = ''; $('status').textContent = 'Không mở được ảnh này. Hãy thử ảnh khác.'; next(); }
}
// Dán hay chọn trùng đúng một ảnh thì bỏ qua: ảnh đang chờ, đang xem, hoặc khách của ảnh đó còn trong danh sách.
let current = '';
const added = new Map();
const printOf = async f => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].join();
async function take(files) {
  let fresh = 0;
  for (const file of files) {
    const print = await printOf(file);
    if (print === current || queue.some(q => q.print === print) || state.guests.some(g => g.id === added.get(print))) continue;
    queue.push({ file, print }); fresh++;
  }
  if (!files.length) return;
  if (!fresh) { if (!busy) $('status').textContent = state.draft ? 'Ảnh này đang được xem lại ở dưới.' : 'Ảnh này đã thêm vào danh sách rồi.'; return; }
  if (state.draft) { $('status').textContent = 'Ảnh mới sẽ được đọc sau khi bạn thêm hoặc bỏ khách đang xem lại.'; $('review').scrollIntoView({ block: 'start' }); }
  next();
}
for (const id of ['shoot', 'pick']) $(id).addEventListener('change', e => { const files = [...e.target.files]; e.target.value = ''; take(files); });

// Dán ảnh ở bất kỳ đâu trên trang. Ảnh chỉ nằm trong bộ nhớ, không thành file trên máy.
document.addEventListener('paste', e => {
  const images = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
  if (images.length) { e.preventDefault(); take(images); }
  else if (e.target.closest?.('#paste')) { e.preventDefault(); $('status').textContent = 'Chưa có ảnh để dán. Hãy sao chép ảnh CCCD (không phải đường dẫn hay chữ) rồi dán lại.'; }
});
$('paste').addEventListener('beforeinput', e => e.preventDefault()); // ô này chỉ nhận ảnh, không nhận chữ

// ---- File Excel ----
const baseBytes = async () => bytesOf(state.own ? state.own.data : (await import('./vendor/template.js')).default);
$('own').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const bytes = new Uint8Array(await f.arrayBuffer()); existing = workbook.read(bytes); lists = workbook.lists(bytes);
    state.own = { name: f.name, data: toB64(bytes) }; $('saved').textContent = persist() ? '' : 'Trình duyệt hết chỗ lưu tạm. Đừng đóng trang trước khi tải file.';
  } catch (err) { $('saved').textContent = err.message; }
  render();
});
$('blank').onclick = async () => { state.own = null; existing = []; persist(); render(); await loadLists(); };
const loadLists = async () => { lists = workbook.lists(await baseBytes()); };
async function download(filename, bytes) {
  const api = window.claude?.use ? await window.claude.use('downloads') : null;
  if (api) return api.save({ filename, data: bytes });
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes])); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
$('save').onclick = async () => {
  const today = `${todayInBangkok().slice(0, 5).replace('/', '.')} VN.xlsx`;
  $('save').disabled = true; $('saved').textContent = 'Đang tạo file…';
  try {
    await download(state.own?.name || today, workbook.fill(await baseBytes(), state.guests));
    $('saved').textContent = `Đã xuất file có ${state.guests.length} khách. Mở file kiểm tra xong thì bấm Xóa danh sách.`;
  } catch (e) {
    $('saved').textContent = e?.code === 'declined' ? 'Chưa tải file.' : `Không tải được file${e?.message ? ': ' + e.message : ''}. Danh sách vẫn còn, hãy thử lại.`;
  }
  $('save').disabled = !state.guests.length;
};
$('clear').onclick = () => { $('confirm').hidden = false; };
$('no').onclick = () => { $('confirm').hidden = true; };
$('yes').onclick = async () => { state.guests = []; state.own = null; existing = []; $('confirm').hidden = true; $('saved').textContent = ''; persist(); render(); await loadLists(); };

if (state.own) try { existing = workbook.read(bytesOf(state.own.data)); } catch { state.own = null; }
render();
const listsReady = loadLists().catch(e => { console.error(e); $('status').textContent = 'Không tải được danh mục tỉnh, phường/xã. Hãy tải lại trang.'; });
// Mở lại khách đang nhập dở. Khách đã có trong danh sách thì bỏ, trừ khi đang sửa chính khách đó.
if (state.draft && state.draft.source !== 'edit' && state.guests.some(g => g.id && g.id === state.draft.id)) { state.draft = null; persist(); }
if (state.draft) listsReady.then(() => {
  review(state.draft);
  if (state.draft.source !== 'edit') $('source').textContent = `Khách này bạn đang nhập dở từ lần trước. Không cần nữa thì bấm Bỏ. ${$('source').textContent}`;
});
