import { parseQr, parseOcr, agree, check, normalizeGuest, todayInBangkok } from './core.js';
import { findQr } from './image.js';
import { makeWorkbook } from './workbook.js';
import { suggestAddress } from './address.js';

const $ = id => document.getElementById(id), FIELDS = ['name', 'room', 'id', 'dob', 'gender', 'arrive', 'province', 'ward', 'detail'], KEY = 'cccd-luu-tru-1';
const bytesOf = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
const toB64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
const workbook = makeWorkbook(fflate);

// own: file người dùng chọn để điền tiếp {name, data}; draft: khách đang xem lại.
let state = { guests: [], draft: null, own: null }, existing = [], lists = { provinces: [], wards: {} }, queue = [], busy = false, confirmed = '', current = '';
const added = new Map(); // dấu vân tay ảnh -> số CCCD đã thêm
try { state = { ...state, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch {}
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch { return false; } };

const nameOf = v => (v || '').slice((v || '').indexOf(' - ') + 1).replace(/^-\s*/, '').trim();
// Báo tin ở khung chụp (status) hoặc khung danh sách (saved). kind: ok, bad, busy; kèm một nút nếu cần.
function say(id, text, kind, button, run) {
  $(id).textContent = text;
  if (text && kind) $(id).dataset.kind = kind; else delete $(id).dataset.kind;
  if (id === 'saved') { $('act').hidden = !button; $('act').textContent = button || ''; $('act').onclick = run || null; }
}
const desktop = () => matchMedia('(hover: hover)').matches; // điện thoại thì không tự chọn ô, để khỏi bật bàn phím

function render() {
  const n = state.guests.length;
  $('base').textContent = state.own ? `Thêm vào ${state.own.name}, đã có ${existing.length} khách` : 'Dùng mẫu danh sách lưu trú trống';
  $('count').textContent = n ? `${n} khách chờ tải` : 'Chưa có khách nào';
  $('savetext').textContent = n ? `Tải file Excel (${n})` : 'Tải file Excel';
  $('save').disabled = !n; $('clear').hidden = !n; $('empty').hidden = !!n; $('blank').hidden = !state.own;
  $('guests').replaceChildren(...state.guests.map((g, i) => {
    const li = document.createElement('li'), box = document.createElement('div'), b = document.createElement('b');
    const line = t => { const s = document.createElement('span'); s.textContent = t; return s; };
    b.textContent = g.name; box.append(b, line(`Phòng ${g.room} · ${g.id}`), line(`${g.dob} · ${g.gender.slice(4)} · đến ${g.arrive}`));
    const place = [g.detail, nameOf(g.ward), nameOf(g.province)].filter(Boolean).join(', ');
    if (place) box.append(line(place));
    const button = (text, run) => { const x = document.createElement('button'); x.type = 'button'; x.textContent = text; x.ariaLabel = `${text} ${g.name}`; x.onclick = run; return x; };
    li.append(box, button('Sửa', () => {
      if (state.draft) { say('status', 'Khung nhập đang có khách chưa thêm. Hãy bấm Thêm vào danh sách hoặc Xóa trống trước.', 'bad'); return $('capture').scrollIntoView({ block: 'start' }); }
      state.guests.splice(i, 1); review({ ...g, source: 'edit', original: g, at: i });
    }), button('Xóa', () => {
      state.guests.splice(i, 1); persist(); render();
      say('saved', `Đã xóa ${g.name}.`, 'busy', 'Hoàn tác', () => { state.guests.splice(i, 0, g); persist(); render(); say('saved', ''); });
    }));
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
  ocr: 'Không đọc được mã QR nên phải nhận dạng chữ, dễ sai dấu họ tên và sai chữ số. Nên bấm Xóa trống rồi chụp lại gần hơn. Nếu dùng kết quả này, hãy so từng ô với thẻ.',
  none: 'Không đọc được thẻ này. Hãy dán ảnh khác rõ hơn, hoặc gõ tay.',
  edit: 'Đang sửa khách trong danh sách.', manual: '',
};
const showError = (f, text) => { $('e-' + f).textContent = text || ''; $(f).ariaInvalid = text ? 'true' : 'false'; };
function showPhoto(url) {
  if ($('photo').src) URL.revokeObjectURL($('photo').src);
  $('photobox').hidden = !url; $('photobox').classList.remove('big');
  if (url) $('photo').src = url; else $('photo').removeAttribute('src');
}
$('photobox').onclick = () => $('photobox').classList.toggle('big');

// Khung nhập luôn mở. draft = null nghĩa là khung đang trống.
function fillForm(draft, photo) {
  const d = draft || { arrive: todayInBangkok() }, edit = draft?.source === 'edit';
  fillProvinces(); $('province').value = d.province || ''; fillWards(); showPrinted(d);
  for (const f of FIELDS) { $(f).value = d[f] || ''; showError(f, ''); }
  $('title').textContent = edit ? 'Sửa khách' : 'Kiểm tra và thêm'; $('skiptext').textContent = edit ? 'Hủy sửa' : 'Xóa trống';
  $('source').textContent = SOURCE[d.source] || ''; $('source').classList.toggle('careful', ['ocr', 'none'].includes(d.source));
  $('review').dataset.on = draft ? '1' : ''; confirmed = ''; showPhoto(photo); showWarnings();
}
function review(draft, photo) {
  if (draft.source !== 'edit' && !draft.ownDate) draft = { ...draft, arrive: todayInBangkok() };
  if (draft.address && !draft.suggested) { const a = suggestAddress(draft.address, lists); draft = { ...draft, ...a, suggested: a, address: draft.source === 'ocr' && !a.province ? '' : draft.address }; }
  state.draft = draft; persist(); render(); fillForm(draft, photo);
  if (!desktop()) $('review').scrollIntoView({ block: 'start' });
  else if (draft.source === 'qr') $('room').focus(); // ô duy nhất còn thiếu
}
function emptyForm() { state.draft = null; current = ''; persist(); fillForm(null); render(); next(); }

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
  $('add').textContent = w.length && confirmed === w.join() ? 'Vẫn thêm' : state.draft?.source === 'edit' ? 'Lưu thay đổi' : 'Thêm vào danh sách';
  return w;
}

$('review').addEventListener('input', e => {
  if (e.target.id === 'province') fillWards();
  const d = state.draft || { source: 'manual' };
  state.draft = { ...d, ...formValue(), ownDate: d.ownDate || e.target.id === 'arrive' };
  $('review').dataset.on = '1'; confirmed = ''; persist(); showError(e.target.id, ''); showWarnings();
});
$('review').addEventListener('change', e => { if (e.target.value) showError(e.target.id, check(normalizeGuest(formValue())).errors[e.target.id]); });
$('review').addEventListener('submit', e => {
  e.preventDefault();
  const d = state.draft || { source: 'manual' };
  if (d.source !== 'edit' && !d.ownDate) $('arrive').value = todayInBangkok(); // qua nửa đêm thì lấy ngày mới
  const g = normalizeGuest(formValue()), { errors } = check(g);
  for (const f of FIELDS) showError(f, errors[f]);
  if (Object.keys(errors).length) return $(FIELDS.find(f => errors[f])).focus();
  for (const f of FIELDS) $(f).value = g[f];
  const w = showWarnings();
  if (w.length && confirmed !== w.join()) { confirmed = w.join(); showWarnings(); return; }
  state.guests.splice(d.at ?? state.guests.length, 0, g);
  if (current) added.set(current, g.id);
  say('saved', ''); say('status', d.source === 'edit' ? `Đã lưu ${g.name}.` : `Đã thêm ${g.name}. Dán ảnh khách tiếp theo.`, 'ok');
  emptyForm();
  if (!busy) { $('capture').scrollIntoView({ block: 'start' }); if (desktop()) $('paste').focus({ preventScroll: true }); }
});
$('skip').onclick = () => {
  const d = state.draft;
  if (d?.source === 'edit') state.guests.splice(d.at, 0, d.original);
  say('status', d?.source === 'edit' ? 'Đã hủy sửa, khách vẫn như cũ.' : 'Đã xóa trống. Dán ảnh hoặc gõ tay khách mới.', 'busy');
  emptyForm(); if (!busy && desktop()) $('paste').focus({ preventScroll: true });
};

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
  say('status', 'Không thấy mã QR, đang nhận dạng chữ…', 'busy');
  try { const g = await within(45000, readText(c)); return { ...g, source: g.id || g.name ? 'ocr' : 'none' }; }
  catch (e) { console.error(e); ocr = null; return { source: 'none' }; }
}
async function next() {
  if (busy || state.draft || !queue.length) return;
  busy = true;
  const { file, print } = queue.shift(), url = URL.createObjectURL(file);
  current = print;
  say('status', queue.length ? `Đang đọc ảnh, còn ${queue.length} ảnh nữa…` : 'Đang đọc ảnh…', 'busy');
  await new Promise(r => setTimeout(r, 30));
  try {
    await listsReady; const g = await readCard(url); busy = false;
    if (state.draft) { queue.unshift({ file, print }); current = ''; URL.revokeObjectURL(url); return waiting(); } // người dùng đã gõ tay trong lúc đọc
    say('status', g.source === 'qr' ? `Đã đọc xong. Nhập số phòng rồi ${desktop() ? 'nhấn Enter' : 'bấm Thêm vào danh sách'}.` : 'Đã đọc xong, cần kiểm tra lại.', g.source === 'qr' ? 'ok' : 'bad');
    review(g, url);
  } catch (e) { console.error(e); URL.revokeObjectURL(url); busy = false; current = ''; say('status', 'Không mở được ảnh này. Hãy thử ảnh khác.', 'bad'); next(); }
}
const waiting = () => say('status', `Còn ${queue.length} ảnh chờ đọc. Hãy thêm hoặc xóa trống khách đang nhập trước.`, 'bad');
// Dán hay chọn trùng đúng một ảnh thì bỏ qua: ảnh đang chờ, đang xem, hoặc khách của ảnh đó còn trong danh sách.
const printOf = async f => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].join();
async function take(files) {
  let fresh = 0;
  for (const file of files) {
    const print = await printOf(file);
    if (print === current || queue.some(q => q.print === print) || state.guests.some(g => g.id === added.get(print))) continue;
    queue.push({ file, print }); fresh++;
  }
  if (!files.length) return;
  if (!fresh) { if (!busy) say('status', state.draft ? 'Ảnh này đang ở khung bên dưới, chưa thêm vào danh sách.' : 'Ảnh này đã thêm vào danh sách rồi.', 'busy'); return; }
  const d = state.draft;
  if (d?.source === 'none' && !FIELDS.some(f => f !== 'arrive' && d[f])) return emptyForm(); // ảnh trước không đọc được thì thay luôn
  if (d) return waiting();
  next();
}
for (const id of ['shoot', 'pick']) $(id).addEventListener('change', e => { const files = [...e.target.files]; e.target.value = ''; take(files); });

// Dán ảnh ở bất kỳ đâu trên trang. Ảnh chỉ nằm trong bộ nhớ, không thành file trên máy.
document.addEventListener('paste', e => {
  const images = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
  if (images.length) { e.preventDefault(); take(images); }
  else if (e.target.closest?.('#paste')) { e.preventDefault(); say('status', 'Chưa có ảnh để dán. Hãy sao chép ảnh CCCD (không phải đường dẫn hay chữ) rồi dán lại.', 'bad'); }
});
$('paste').addEventListener('beforeinput', e => e.preventDefault()); // ô này chỉ nhận ảnh, không nhận chữ

// ---- File Excel ----
const baseBytes = async () => bytesOf(state.own ? state.own.data : (await import('./vendor/template.js')).default);
$('own').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const bytes = new Uint8Array(await f.arrayBuffer()), rows = workbook.read(bytes); lists = workbook.lists(bytes); existing = rows;
    state.own = { name: f.name, data: toB64(bytes) }; say('saved', '');
    if (!persist()) say('saved', 'Trình duyệt hết chỗ lưu tạm. Đừng đóng trang trước khi tải file.', 'bad');
    const inFile = g => rows.some(x => x.id === g.id), n = state.guests.filter(inFile).length;
    if (n) say('saved', `${n} khách trong danh sách đã có sẵn trong file này. Nếu giữ lại, họ sẽ bị ghi hai lần.`, 'bad', `Bỏ ${n} khách trùng`, () => { state.guests = state.guests.filter(g => !inFile(g)); persist(); render(); say('saved', `Đã bỏ ${n} khách trùng.`, 'ok'); });
  } catch (err) { say('saved', err.message, 'bad'); }
  render();
});
$('blank').onclick = async () => { state.own = null; existing = []; persist(); render(); say('saved', ''); await loadLists(); };
const loadLists = async () => { lists = workbook.lists(await baseBytes()); };
async function download(filename, bytes) {
  const api = window.claude?.use ? await window.claude.use('downloads') : null;
  if (api) return api.save({ filename, data: bytes });
  // App cài trên iPhone không tải file như Safari được: mở bảng Chia sẻ để lưu vào Tệp hoặc gửi đi.
  const file = new File([bytes], filename, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  if (navigator.standalone && navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] });
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes])); a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function deliver(name, bytes, n) {
  try {
    await download(name, bytes);
    say('saved', `Đã ${navigator.standalone ? `xuất ${name}` : `tải ${name} vào thư mục Tải xuống`}, có ${n} khách mới. Mở file kiểm tra xong thì bấm Xóa danh sách.`, 'ok');
  } catch (e) {
    // iPhone chỉ cho mở bảng Chia sẻ ngay sau khi bấm; tạo file lâu quá thì phải bấm thêm lần nữa.
    if (e?.name === 'NotAllowedError') return say('saved', `File ${name} đã sẵn sàng.`, 'busy', 'Lưu hoặc gửi file', () => deliver(name, bytes, n));
    if (e?.code === 'declined' || e?.name === 'AbortError') return say('saved', 'Chưa tải file.', 'bad');
    throw e;
  }
}
$('save').onclick = async () => {
  const today = `${todayInBangkok().slice(0, 5).replace('/', '.')} VN.xlsx`, name = state.own?.name || today;
  $('save').disabled = true; say('saved', 'Đang tạo file…', 'busy');
  if (innerWidth < 900) $('list').scrollIntoView({ block: 'start' });
  try {
    await deliver(name, workbook.fill(await baseBytes(), state.guests), state.guests.length);
  } catch (e) {
    say('saved', `Không tải được file${e?.message ? ': ' + e.message : ''}. Danh sách vẫn còn, hãy thử lại.`, 'bad');
  }
  $('save').disabled = !state.guests.length;
};
$('clear').onclick = () => { $('confirm').hidden = false; $('no').focus(); };
$('no').onclick = () => { $('confirm').hidden = true; };
$('yes').onclick = async () => { state.guests = []; state.own = null; existing = []; added.clear(); $('confirm').hidden = true; persist(); render(); showWarnings(); say('saved', 'Đã xóa danh sách.', 'ok'); await loadLists(); };

if (state.own) try { existing = workbook.read(bytesOf(state.own.data)); } catch { state.own = null; }
// Khách đã có trong danh sách thì không mở lại, trừ khi đang sửa chính khách đó.
if (state.draft && state.draft.source !== 'edit' && state.guests.some(g => g.id && g.id === state.draft.id)) { state.draft = null; persist(); }
render(); fillForm(state.draft);
const listsReady = loadLists().then(() => {
  const d = state.draft; // giữ nguyên những gì đã gõ trong lúc chờ
  fillProvinces(); $('province').value = d?.province || ''; fillWards(); $('ward').value = d?.ward || '';
}).catch(e => { console.error(e); say('status', 'Không tải được danh mục tỉnh, phường/xã. Hãy tải lại trang.', 'bad'); });
if (state.draft && state.draft.source !== 'edit') say('status', 'Khách ở khung dưới bạn đang nhập dở từ lần trước. Không cần nữa thì bấm Xóa trống.', 'busy');
if (desktop() && !state.draft) $('paste').focus({ preventScroll: true });
