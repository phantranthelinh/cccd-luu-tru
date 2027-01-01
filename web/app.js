import { parseQr, parseOcr, agree, check, normalizeGuest, todayInBangkok, toPicker, fromPicker } from './core.js';
import { findQr } from './image.js';
import { makeWorkbook } from './workbook.js';
import { suggestAddress } from './address.js';
import { readSide, canPair, samePerson, combine } from './pair.js';
import { makeSheet, lockUrl, unlockUrl } from './sheet.js';
import { searchable } from './pick.js';
import lock from './lock.js';

const $ = id => document.getElementById(id), FIELDS = ['name', 'room', 'id', 'dob', 'gender', 'arrive', 'depart', 'province', 'ward', 'detail'], DATES = ['dob', 'arrive', 'depart'], KEY = 'cccd-luu-tru-1';
const bytesOf = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
const toB64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
const workbook = makeWorkbook(fflate);

// own: file người dùng chọn để điền tiếp {name, data}; draft: khách đang xem lại.
let state = { guests: [], draft: null, own: null }, existing = [], lists = { provinces: [], wards: {} }, queue = [], busy = false, confirmed = '', current = [], reading = null; // current: (các) ảnh của khách đang ở khung nhập; reading: ảnh đang đọc
const added = new Map(); // dấu vân tay ảnh -> số CCCD đã thêm
try { state = { ...state, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch {}
const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); return true; } catch { return false; } };

// ---- Mã PIN vào trang, mỗi máy hỏi một lần. Đổi PIN thì mã khóa đổi nên mọi máy phải nhập lại. ----
let gateUrl = '';
if (lock && localStorage.getItem(KEY + '-mo') !== lock.data) {
  $('gate').hidden = false; $('gatepass').focus();
  await new Promise(ok => $('gate').addEventListener('submit', async e => {
    e.preventDefault(); const button = e.target.querySelector('button'); button.disabled = true; $('gatenote').textContent = '';
    gateUrl = await unlockUrl($('gatepass').value, lock); button.disabled = false; $('gatepass').value = '';
    if (!gateUrl) { $('gatenote').textContent = 'Mã PIN chưa đúng.'; return $('gatepass').focus(); }
    $('gate').hidden = true; ok();
  }));
}
document.body.removeAttribute('data-locked');

// Đọc và ghi ô nhập. Ngày trong khách luôn là ngày/tháng/năm, chỉ riêng ô chọn ngày dùng dạng khác.
const get = f => DATES.includes(f) ? fromPicker($(f).value) : $(f).value, put = (f, v) => { $(f).value = DATES.includes(f) ? toPicker(v) : v || ''; spell(f); };
// Ô ngày xếp ngày, tháng theo cài đặt của từng máy mà trang không biết được, nên ngày dễ lẫn (05/03 hay 03/05) thì ghi thêm bằng chữ.
function spell(f) {
  if (!DATES.includes(f)) return;
  const [day, month] = get(f).split('/').map(Number), note = $(f).parentElement.querySelector('.spell') || document.createElement('span');
  note.className = 'spell'; note.textContent = month && day <= 12 && day !== month ? `ngày ${day} tháng ${month}` : ''; $(f).after(note);
}

const nameOf = v => (v || '').slice((v || '').indexOf(' - ') + 1).replace(/^-\s*/, '').trim();
// Báo tin ở khung chụp (status) hoặc khung danh sách (saved). kind: ok, bad, busy; kèm một nút nếu cần.
function say(id, text, kind, button, run) {
  $(id).textContent = text;
  if (text && kind) $(id).dataset.kind = kind; else delete $(id).dataset.kind;
  if (id === 'saved') { $('act').hidden = !button; $('act').textContent = button || ''; $('act').onclick = run || null; }
}
const phone = matchMedia('(max-width:600px)');
// Trên điện thoại nút dùng biểu tượng hoặc một chữ, nên lời nhắc cũng gọi tên nút theo đó.
const ADD = () => phone.matches ? 'Thêm' : 'Thêm vào danh sách', CLEAR = () => phone.matches ? 'dấu X' : 'Xóa trống', WIPE = () => phone.matches ? 'thùng rác ở đầu danh sách' : 'Xóa danh sách';
const desktop = () => matchMedia('(hover: hover)').matches; // điện thoại thì không tự chọn ô, để khỏi bật bàn phím

function render() {
  const n = state.guests.length;
  $('base').textContent = state.own ? `Thêm vào ${state.own.name}, đã có ${existing.length} khách` : 'Dùng mẫu danh sách lưu trú trống';
  $('count').textContent = n ? `${n} khách chờ tải` : 'Chưa có khách nào';
  $('base').toggleAttribute('data-own', !!state.own);
  $('savecount').textContent = n ? `(${n})` : '';
  $('save').disabled = !n; $('clear').hidden = !n; $('empty').hidden = !!n; $('blank').hidden = !state.own;
  $('guests').replaceChildren(...state.guests.map((g, i) => {
    const li = document.createElement('li'), box = document.createElement('div'), b = document.createElement('b');
    const line = t => { const s = document.createElement('span'); s.textContent = t; return s; };
    b.textContent = g.name; box.append(b, line(`Phòng ${g.room} · ${g.id}`), line(`${g.dob} · ${g.gender.slice(4)} · đến ${g.arrive}${g.depart ? ` · đi ${g.depart}` : ''}`));
    const place = [g.detail, nameOf(g.ward), nameOf(g.province)].filter(Boolean).join(', ');
    if (place) box.append(line(place));
    const button = (text, run) => { const x = document.createElement('button'); x.type = 'button'; x.title = text; x.innerHTML = `<svg class="narrow" aria-hidden="true"><use href="#i-${text === 'Sửa' ? 'edit' : 'trash'}"/></svg><span class="t">${text}</span>`; x.ariaLabel = `${text} ${g.name}`; x.onclick = run; return x; };
    li.append(box, button('Sửa', () => {
      if (state.draft) { say('status', `Khung nhập đang có khách chưa thêm. Hãy bấm ${ADD()} hoặc ${CLEAR()} trước.`, 'bad'); return $('capture').scrollIntoView({ block: 'start' }); }
      state.guests.splice(i, 1); review({ ...g, source: 'edit', original: g, at: i });
    }), button('Xóa', () => {
      state.guests.splice(i, 1); persist(); render(); sheet.del(g.key);
      say('saved', `Đã xóa ${g.name}.`, 'busy', 'Hoàn tác', () => { state.guests.splice(i, 0, g); persist(); render(); sheet.put(g); say('saved', ''); });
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
for (const id of ['province', 'ward']) searchable($(id));
// Dòng báo dưới các ô địa chỉ: đang điền địa chỉ sau sáp nhập hay địa chỉ đúng như trên thẻ.
function showPrinted(d) {
  const box = $('printed'), s = d.suggested || {}, title = document.createElement('b'), choices = !d.ward && s.choices || [];
  box.replaceChildren(); box.dataset.kind = !d.address ? '' : !d.ward ? 'bad' : s.merged ? 'ok' : '';
  if (!d.address) return;
  title.textContent = !s.province && !d.ward ? 'Không nhận ra tỉnh/thành, hãy chọn tay.'
    : choices.length ? 'Địa chỉ cũ này có thể thuộc một trong các xã mới sau, hãy chọn:'
    : !d.ward ? (s.merged ? 'Địa chỉ trên thẻ là địa chỉ cũ, chưa rõ phường/xã mới, hãy chọn tay.' : 'Không có phường/xã này trong danh mục mới, hãy chọn tay.')
    : s.merged ? '✓ Đã điền địa chỉ sau sáp nhập, không phải địa chỉ in trên thẻ.' : 'Địa chỉ trên thẻ đã là địa chỉ mới.';
  const pick = choices.map(name => {
    const x = document.createElement('button'); x.type = 'button'; x.textContent = name;
    x.onclick = () => {
      const ward = lists.wards[lists.provinces.find(p => p.value === s.province)?.code]?.find(w => w.name === name);
      if (!ward) return;
      if ($('province').value !== s.province) { $('province').value = s.province; fillWards(); }
      $('ward').value = ward.value; $('ward').dispatchEvent(new Event('input', { bubbles: true })); $('ward').focus();
    };
    return x;
  });
  const row = document.createElement('span'), card = document.createElement('span');
  row.className = 'picks'; row.append(...pick); card.textContent = `Trên thẻ: ${d.address}`;
  box.append(...[title.textContent && title, pick.length && row, card].filter(Boolean));
}

const SOURCE = {
  qr: '',
  get ocr() { return `Không đọc được mã QR nên phải nhận dạng chữ, dễ sai dấu họ tên và sai chữ số. Nên bấm ${CLEAR()} rồi chụp lại gần hơn. Nếu dùng kết quả này, hãy so từng ô với thẻ.`; },
  two: 'Không đọc được mã QR nên phải nhận dạng chữ trên cả 2 mặt thẻ. Hãy so từng ô với thẻ trước khi thêm.',
  none: 'Không đọc được thẻ này. Hãy dán ảnh khác rõ hơn, hoặc gõ tay.',
  edit: 'Đang sửa khách trong danh sách.', manual: '',
};
const showError = (f, text) => { $('e-' + f).textContent = text || ''; $(f).ariaInvalid = text ? 'true' : 'false'; };
// Ảnh nhỏ hiện ngay dưới ô dán: ảnh của khách đang nhập, ảnh đang đọc, rồi các ảnh đang chờ. Bấm vào để phóng to, bấm thùng rác để xóa ảnh gửi nhầm.
const urls = new Map(), shots = () => [...current, ...reading ? [reading] : [], ...queue];
const urlOf = item => { if (!urls.has(item)) urls.set(item, URL.createObjectURL(item.file)); return urls.get(item); };
function thumbs() {
  const all = shots();
  for (const [item, url] of urls) if (!all.includes(item)) { URL.revokeObjectURL(url); urls.delete(item); }
  $('thumbs').hidden = !all.length;
  $('thumbs').replaceChildren(...all.map(item => {
    const box = document.createElement('div'), x = document.createElement('button'), img = document.createElement('img'), text = document.createElement('span'), del = document.createElement('button');
    box.className = 'shot'; box.classList.toggle('big', !!item.big);
    x.type = del.type = 'button'; x.title = 'Bấm để phóng to hoặc thu nhỏ';
    img.src = urlOf(item); img.alt = 'Ảnh thẻ vừa dán';
    text.textContent = item === reading ? 'Đang đọc…' : current.includes(item) ? 'Đang nhập' : 'Đang chờ';
    x.onclick = () => { item.big = box.classList.toggle('big'); };
    del.className = 'del'; del.title = del.ariaLabel = 'Xóa ảnh này'; del.innerHTML = '<svg aria-hidden="true"><use href="#i-trash"/></svg>';
    del.onclick = () => removeShot(item);
    x.append(img, text); box.append(x, del); return box;
  }));
}
// Xóa một ảnh gửi nhầm. Thông tin đọc từ ảnh đó cũng bỏ theo; gone để việc đọc đang chạy dở không dùng ảnh này nữa.
function removeShot(item) {
  const d = state.draft, rest = current.filter(x => x !== item);
  item.gone = true;
  if (asking.includes(item)) answer?.(false);
  if (current.includes(item)) {
    say('status', 'Đã xóa ảnh. Dán ảnh khác hoặc gõ tay khách mới.', 'busy');
    if (rest.length && d.source === 'qr' && rest[0].side?.source === 'qr') { // thông tin lấy từ QR của ảnh còn lại nên giữ nguyên
      current = rest; say('status', 'Đã xóa ảnh. Thông tin khách lấy từ ảnh còn lại nên vẫn giữ nguyên.', 'busy');
    } else if (rest.length) { // đọc lại riêng ảnh còn lại, giữ những ô đã tự gõ
      rest[0].seen = null; rest[0].old = d; queue.unshift(rest[0]); emptyForm();
    } else if (d.source === 'none' && !isBlank(d)) { // ảnh không đọc được, thông tin là do người dùng gõ
      current = []; state.draft = { ...d, source: 'manual' }; persist(); $('source').textContent = ''; $('source').classList.remove('careful');
      if (queue.length && !busy) waiting(); else say('status', 'Đã xóa ảnh. Thông tin bạn gõ vẫn giữ nguyên.', 'busy');
    } else emptyForm();
  } else if (item === reading) {
    reading = null; say('status', queue.length ? 'Đã xóa ảnh. Đang chuyển sang ảnh tiếp theo…' : 'Đã xóa ảnh. Dán ảnh khác hoặc gõ tay khách mới.', 'busy');
  } else {
    queue = queue.filter(q => q !== item);
    if (busy) say('status', 'Đã xóa ảnh. Đang đọc ảnh còn lại…', 'busy'); else waiting();
  }
  thumbs();
  if (desktop() && !state.draft) $('paste').focus({ preventScroll: true }); // dán lại ảnh đúng được ngay
}

// Điện thoại: nút Thêm và Xóa trống nằm trên đầu khung nhập, cuộn tới đâu cũng thấy. Cảnh báo nằm ngay dưới nút để không bị khuất.
function arrange() {
  if (phone.matches) { $('bar').prepend($('skip')); $('review').prepend($('bar'), $('warnings')); }
  else { $('formhead').append($('skip')); $('review').append($('warnings'), $('bar')); }
  $('more').open = !phone.matches;
}
phone.addEventListener('change', () => { arrange(); showWarnings(); }); arrange();

// Khung nhập luôn mở. draft = null nghĩa là khung đang trống.
function fillForm(draft) {
  const d = draft || { arrive: todayInBangkok() }, edit = draft?.source === 'edit';
  fillProvinces(); $('province').value = d.province || ''; fillWards(); showPrinted(d);
  for (const f of FIELDS) { put(f, d[f]); showError(f, ''); }
  $('title').textContent = edit ? 'Sửa khách' : 'Kiểm tra và thêm'; $('skiptext').textContent = edit ? 'Hủy sửa' : 'Xóa trống';
  $('source').textContent = SOURCE[d.source] || ''; $('source').classList.toggle('careful', ['ocr', 'two', 'none'].includes(d.source));
  $('review').dataset.on = draft ? '1' : ''; confirmed = ''; thumbs(); showWarnings();
}
// kept: những ô người dùng đã tự sửa, giữ lại khi ghép thêm mặt thứ hai.
function review(draft, kept = {}) {
  if (draft.source !== 'edit' && !draft.ownDate) draft = { ...draft, arrive: todayInBangkok() };
  if (draft.address && !draft.suggested) { const a = suggestAddress(draft.address, lists, draft.issued); draft = { ...draft, province: a.province, ward: a.ward, detail: a.detail, suggested: a, address: ['ocr', 'two'].includes(draft.source) && !a.province ? '' : draft.address }; }
  draft = { ...draft, dob: fromPicker(toPicker(draft.dob)) }; // nhận dạng chữ có thể ra ngày không có thật, ô ngày không hiện được
  draft = { ...draft, shown: Object.fromEntries(FIELDS.map(f => [f, draft[f] || ''])), ...kept };
  state.draft = draft; persist(); render(); fillForm(draft);
  if (!desktop()) $($('thumbs').hidden ? 'review' : 'thumbs').scrollIntoView({ block: 'start' });
  else if (draft.source === 'qr') $('room').focus(); // ô duy nhất còn thiếu
}
function emptyForm() { state.draft = null; current = []; answer?.(false); persist(); fillForm(null); render(); next(); }

const formValue = () => Object.fromEntries(FIELDS.map(f => [f, get(f)]));
function warningsFor(g) {
  const w = check(g).warnings;
  if (g.id && state.guests.some(x => x.id === g.id)) w.push('Số CCCD này đã có trong danh sách.');
  const old = g.id && existing.find(x => x.id === g.id);
  if (old) w.push(`Số CCCD này đã có trong file, dòng ${old.row}.`);
  return w;
}
// Ngày gõ dở thì ô ngày trả về rỗng như chưa nhập, phải hỏi riêng để không lặng lẽ bỏ mất ngày đi.
function errorsOf(g) {
  const { errors } = check(g);
  for (const f of DATES) if ($(f).validity.badInput) errors[f] = 'Ngày chưa đủ hoặc không có thật';
  return errors;
}
function showWarnings() {
  const w = warningsFor(normalizeGuest(formValue()));
  $('warnings').replaceChildren(...w.map(t => { const li = document.createElement('li'); li.textContent = t; return li; }));
  $('addtext').textContent = w.length && confirmed === w.join() ? 'Vẫn thêm' : state.draft?.source === 'edit' ? (phone.matches ? 'Lưu' : 'Lưu thay đổi') : ADD();
  return w;
}

$('review').addEventListener('input', e => {
  if (e.target.id === 'province') fillWards();
  const d = state.draft || { source: 'manual' };
  state.draft = { ...d, ...formValue(), ownDate: d.ownDate || e.target.id === 'arrive' };
  $('review').dataset.on = '1'; confirmed = ''; persist(); showError(e.target.id, ''); spell(e.target.id); showWarnings();
  if (['province', 'ward'].includes(e.target.id)) showPrinted(state.draft);
});
$('review').addEventListener('change', e => {
  if (e.target.value && !DATES.includes(e.target.id)) showError(e.target.id, errorsOf(normalizeGuest(formValue()))[e.target.id]); });
// Ô ngày báo thay đổi sau từng chữ số của năm, nên chờ rời ô mới kiểm tra.
$('review').addEventListener('focusout', e => {
  const f = e.target.id; if (DATES.includes(f) && ($(f).value || $(f).validity.badInput)) showError(f, errorsOf(normalizeGuest(formValue()))[f]); });
$('review').addEventListener('submit', e => {
  e.preventDefault();
  const d = state.draft || { source: 'manual' };
  if (d.source !== 'edit' && !d.ownDate) put('arrive', todayInBangkok()); // qua nửa đêm thì lấy ngày mới
  const g = { ...normalizeGuest(formValue()), key: d.original?.key || crypto.randomUUID() }, errors = errorsOf(g);
  for (const f of FIELDS) showError(f, errors[f]);
  if (Object.keys(errors).length) return $(FIELDS.find(f => errors[f])).focus();
  for (const f of FIELDS) put(f, g[f]);
  const w = showWarnings();
  if (w.length && confirmed !== w.join()) { confirmed = w.join(); showWarnings(); if (phone.matches) $('review').scrollIntoView({ block: 'start' }); return; }
  state.guests.splice(d.at ?? state.guests.length, 0, g); sheet.put(g);
  for (const item of current) added.set(item.print, g.id);
  say('saved', ''); say('status', d.source === 'edit' ? `Đã lưu ${g.name}.` : `Đã thêm ${g.name}. Dán ảnh khách tiếp theo.`, 'ok');
  emptyForm();
  if (!busy) { $('capture').scrollIntoView({ block: 'start' }); if (desktop()) $('paste').focus({ preventScroll: true }); }
});
$('skip').onclick = () => {
  const d = state.draft;
  if (!d) reading = null; // khung đang trống thì bỏ luôn ảnh đang đọc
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

async function readQr(c) {
  const text = await findQr(grayOf(c), await loadZxing(), t => !!parseQr(t), { onBlur: () => say('status', 'Chưa thấy mã QR, đang làm nét ảnh…', 'busy') });
  return text && { ...parseQr(text), source: 'qr' };
}
async function readCard(item) {
  const c = await draw(urlOf(item)), qr = await readQr(c);
  if (qr) return qr;
  if (item.gone) return { source: 'none' };
  say('status', 'Không thấy mã QR, đang nhận dạng chữ…', 'busy');
  try { const g = await within(45000, readText(c)); return { ...g, source: g.id || g.name ? 'ocr' : 'none' }; }
  catch (e) { console.error(e); ocr = null; return { source: 'none' }; }
}
// ---- Khi có 2 ảnh: ghép hai mặt của một thẻ ----
// Lấy kênh màu sáng nhất để nền hoa văn mờ đi. Kiểu 11 tìm từng dòng chữ rời, kiểu 6 đọc tốt ba dòng mã ở mặt sau.
async function readSides(c) {
  const worker = await loadOcr(), texts = [];
  const read = async (long, mode) => {
    const k = Math.min(3, long / Math.max(c.width, c.height)), big = document.createElement('canvas');
    big.width = c.width * k; big.height = c.height * k;
    const x = big.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, big.width, big.height);
    const img = x.getImageData(0, 0, big.width, big.height), p = img.data;
    for (let i = 0; i < p.length; i += 4) p[i] = p[i + 1] = p[i + 2] = Math.max(p[i], p[i + 1], p[i + 2]);
    x.putImageData(img, 0, 0);
    await worker.setParameters({ tessedit_pageseg_mode: mode });
    texts.push((await worker.recognize(big)).data.text);
  };
  try {
    await read(2800, '11'); await read(2100, '11');
    if (readSide(texts).side !== 'front') { await read(2800, '6'); await read(2100, '6'); }
  } finally { await worker.setParameters({ tessedit_pageseg_mode: '6' }); } // trả về như cũ cho cách đọc một ảnh
  return readSide(texts);
}
async function sideOf(item) {
  if (item.side) return item.side;
  const url = URL.createObjectURL(item.file);
  try {
    const c = await draw(url); item.side = await readQr(c);
    if (!item.side && item.gone) return { side: '' };
    if (!item.side) { say('status', 'Có 2 ảnh, đang xem có phải hai mặt của một thẻ không…', 'busy'); item.side = await within(60000, readSides(c)); }
  } catch (e) { console.error(e); ocr = null; item.side = { side: '' }; }
  finally { URL.revokeObjectURL(url); }
  return item.side;
}

let answer = null, asking = []; // asking: hai ảnh đang hỏi có cùng một thẻ không
function ask(a, b) {
  const urls = [a, b].map(x => URL.createObjectURL(x.file));
  $('ask1').src = urls[0]; $('ask2').src = urls[1]; $('ask').hidden = false;
  say('status', '');
  return new Promise(ok => { answer = ok; asking = [a, b]; }).finally(() => { answer = null; asking = []; $('ask').hidden = true; for (const [i, u] of urls.entries()) { $('ask' + (i + 1)).removeAttribute('src'); URL.revokeObjectURL(u); } });
}
$('same').onclick = () => answer?.(true);
$('differ').onclick = () => answer?.(false);

// Ảnh đã đọc được QR là đủ thông tin, chỉ cần xem ảnh kế tiếp có phải mặt còn lại để khỏi thành khách thứ hai.
const candidates = item => (item.side?.source === 'qr' ? queue.slice(0, 1) : queue).filter(q => !item.seen?.has(q));
async function findPair(item) {
  const a = await sideOf(item); let maybe = null;
  for (const other of candidates(item)) {
    if (item.gone) return null;
    if (other.gone) continue;
    const b = await sideOf(other);
    if (item.gone || other.gone) continue;
    const same = canPair(a, b) && samePerson(a, b);
    (item.seen ??= new Set()).add(other);
    if (same === true) return { other, guest: combine(a, b) };
    if (same === null) maybe ??= other;
  }
  return maybe && !item.gone && !maybe.gone && await ask(item, maybe) ? { other: maybe, guest: combine(a, maybe.side) } : null;
}
const drop = item => { queue = queue.filter(q => q !== item); thumbs(); };
const done = (g, paired) => say('status', `${paired ? 'Đã ghép 2 mặt của một thẻ' : 'Đã đọc xong'}${g.source === 'qr' ? `. Nhập số phòng rồi ${desktop() ? 'nhấn Enter' : `bấm ${ADD()}`}.` : ', cần kiểm tra lại.'}`, g.source === 'qr' ? 'ok' : 'bad');

// Ảnh mới đến khi khung nhập đang có khách đọc từ một ảnh: nếu là mặt còn lại thì điền tiếp vào khách đó.
async function join() {
  if (busy) return;
  const [item] = current;
  if (!state.draft || current.length !== 1 || !candidates(item).length) return state.draft ? waiting() : next();
  busy = true; say('status', 'Đang đọc ảnh mới…', 'busy');
  let pair = null;
  try { pair = await findPair(item); } catch (e) { console.error(e); }
  busy = false;
  if (current[0] !== item) { // khách đã được thêm hoặc xóa trong lúc đọc
    if (pair && added.has(item.print)) { drop(pair.other); added.set(pair.other.print, added.get(item.print)); }
    return state.draft ? queue.length && waiting() : settle();
  }
  const d = state.draft;
  if (!pair) {
    if (candidates(item).length) return join();
    return queue.length && d.source === 'none' && isBlank(d) ? emptyForm() : waiting();
  }
  drop(pair.other); current = [item, pair.other]; thumbs();
  done(pair.guest, true);
  if (d.source === 'qr') return; // mặt kia không thêm gì mới
  reviewAgain(pair.guest, d);
}
// Điền thông tin mới đọc được vào khung, giữ những ô người dùng đã tự gõ ở bản nhập trước (d).
function reviewAgain(guest, d) {
  const mine = f => (d[f] || '') !== (d.shown?.[f] || ''), place = ['province', 'ward', 'detail'];
  const keep = FIELDS.filter(f => place.includes(f) ? place.some(mine) : mine(f) && !(guest.source === 'qr' && ['name', 'dob', 'gender', 'id'].includes(f)));
  review({ ...guest, arrive: d.arrive, ownDate: d.ownDate }, Object.fromEntries(keep.map(f => [f, d[f] || ''])));
}
// Ảnh đang đọc đã bị bỏ giữa chừng: đọc ảnh kế tiếp, hết ảnh thì thay dòng "đang đọc" còn sót lại.
function settle() {
  if (!queue.length && !state.draft && $('status').dataset.kind === 'busy') say('status', 'Dán ảnh hoặc gõ tay khách tiếp theo.');
  next();
}

async function next() {
  if (busy || state.draft || !queue.length) return;
  busy = true;
  const item = reading = queue.shift(); let pair = null;
  thumbs();
  say('status', queue.length ? `Đang đọc ảnh, còn ${queue.length} ảnh nữa…` : 'Đang đọc ảnh…', 'busy');
  await new Promise(r => setTimeout(r, 30));
  try {
    await listsReady;
    if (queue.length) pair = await findPair(item);
    const g = item.gone ? null : pair?.guest || (item.side?.source === 'qr' ? item.side : await readCard(item)); busy = false;
    if (reading !== item) return settle(); // đã bấm Xóa trống hoặc xóa ảnh trong lúc đọc
    reading = null;
    if (g.source === 'qr' && !pair) item.side = g;
    if (state.draft) { item.seen = null; queue.unshift(item); return waiting(); } // người dùng đã gõ tay trong lúc đọc
    if (pair) drop(pair.other);
    current = pair ? [item, pair.other] : [item];
    done(g, !!pair);
    if (item.old) { const d = item.old; item.old = null; reviewAgain(g, d); } else review(g);
    if (!pair && candidates(item).length) join(); // ảnh thứ hai đến trong lúc đọc ảnh đầu
  } catch (e) { console.error(e); busy = false; if (reading === item) { reading = null; say('status', 'Không mở được ảnh này. Hãy thử ảnh khác.', 'bad'); } thumbs(); settle(); }
}
const isBlank = d => !FIELDS.some(f => f !== 'arrive' && d[f]);
const waiting = () => { thumbs(); if (!queue.length) return say('status', 'Đã xóa ảnh. Khách đang nhập vẫn giữ nguyên.', 'busy'); say('status', `Còn ${queue.length} ảnh chờ đọc. Hãy thêm hoặc xóa trống khách đang nhập trước.`, 'bad'); };
// Dán hay chọn trùng đúng một ảnh thì bỏ qua: ảnh đang chờ, đang xem, hoặc khách của ảnh đó còn trong danh sách.
const printOf = async f => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].join();
async function take(files) {
  let fresh = 0;
  for (const file of files) {
    const print = await printOf(file);
    if (shots().some(q => q.print === print) || state.guests.some(g => g.id === added.get(print))) continue;
    queue.push({ file, print }); fresh++;
  }
  if (!files.length) return;
  thumbs();
  if (!fresh) { if (!busy) say('status', state.draft ? 'Ảnh này đang ở khung bên dưới, chưa thêm vào danh sách.' : 'Ảnh này đã thêm vào danh sách rồi.', 'busy'); return; }
  const d = state.draft;
  if (d?.source === 'none' && isBlank(d) && !current.length) return emptyForm(); // ảnh trước không đọc được thì thay luôn
  if (d && !busy) return join();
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
// Điện thoại: một nút Dán thay cho ô dán. iPhone chỉ đưa ảnh PNG qua clipboard.read, còn ảnh CCCD thường là JPEG hay HEIC,
// nên ở đó phải dùng lệnh dán của máy: lệnh này gửi ảnh vào sự kiện paste ở trên. Máy khác không có lệnh đó thì dùng clipboard.read.
const canPaste = (() => { try { return document.queryCommandSupported('paste'); } catch { return false; } })();
$('pastebtn').hidden = !canPaste && !navigator.clipboard?.read;
function systemPaste() {
  let got = false; const seen = () => { got = true; };
  document.addEventListener('paste', seen, true);
  $('paste').focus({ preventScroll: true }); // lệnh dán chỉ chạy khi đang ở trong ô gõ được
  try { document.execCommand('paste'); } catch (e) { console.error(e); }
  document.removeEventListener('paste', seen, true); $('paste').blur();
  return got;
}
// Nút không dán được thì hiện ô dán để nhấn giữ.
const holdPaste = text => { $('drop').dataset.hold = ''; say('status', `${text} Hãy nhấn giữ ô có viền đứt ở trên rồi chọn Dán, hoặc dùng nút Ảnh.`, 'bad'); };
$('pastebtn').onclick = async () => {
  if (canPaste) { if (!systemPaste()) holdPaste('Chưa dán được.'); return; }
  try {
    const files = [];
    for (const item of await navigator.clipboard.read()) { const type = item.types.find(t => t.startsWith('image/')); if (type) files.push(new File([await item.getType(type)], 'dan', { type })); }
    if (files.length) await take(files); else holdPaste('Chưa thấy ảnh đã sao chép.');
  } catch (e) { console.error(e); holdPaste('Chưa dán được.'); }
};
$('paste').addEventListener('beforeinput', e => e.preventDefault()); // ô này chỉ nhận ảnh, không nhận chữ

// ---- Google Sheet ----
const SHEET = {
  off: () => ['Chưa kết nối. Kết nối một lần thì khách thêm từ mọi máy đều vào chung một Google Sheet.', ''],
  sending: () => ['Đang ghi vào Google Sheet…', 'busy'],
  ok: at => [`Đã kết nối, khách bạn thêm tự vào Google Sheet.${at ? ` Ghi lần cuối lúc ${new Date(at).toLocaleTimeString('vi', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' })}.` : ''}`, 'ok'],
  failed: (at, n) => [`Còn ${n} thay đổi chưa vào Google Sheet. Trang sẽ tự gửi lại khi có mạng, đừng xóa dữ liệu trình duyệt lúc này.`, 'bad'],
};
const sheet = makeSheet({
  load: () => { try { return JSON.parse(localStorage.getItem(KEY + '-sheet') || '{}'); } catch { return {}; } },
  save: v => { try { localStorage.setItem(KEY + '-sheet', JSON.stringify(v)); } catch {} },
  // Gửi dạng chữ thường để trình duyệt không phải hỏi trước, vì Apps Script không trả lời kiểu hỏi đó.
  post: async (url, body) => (await fetch(url, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(40000) })).json(),
  show({ state: s, pending, at }) { say('sheettext', ...SHEET[s](at, pending)); $('resend').hidden = s !== 'failed'; $('unlink').hidden = s === 'off'; $('lockform').hidden = s === 'off';
    // Cài xong thì ẩn cả mục này; mở lại bằng cách thêm ?caidat vào cuối đường dẫn. Riêng lúc còn khách chưa gửi được thì luôn hiện để báo.
    const set = s === 'off' || !lock || /cai-?dat/.test(location.search);
    $('setup').hidden = !set; $('sheetbox').hidden = !set && s !== 'failed'; },
});
const keyed = () => { for (const g of state.guests) g.key ??= crypto.randomUUID(); persist(); return state.guests; };
$('resend').onclick = () => sheet.flush();
addEventListener('online', () => sheet.flush());
setInterval(() => { if (!$('resend').hidden) sheet.flush(); }, 60000);
let code = '';
$('setup').addEventListener('toggle', async () => { try { code ||= await (await fetch('google-sheet.txt', { cache: 'no-cache' })).text(); } catch (e) { console.error(e); } });
$('copycode').onclick = async () => {
  try { if (!code) throw new Error('Chưa tải được mã'); await navigator.clipboard.writeText(code); say('setupnote', 'Đã chép mã. Dán vào Apps Script.', 'ok'); }
  catch (e) { console.error(e); open('google-sheet.txt'); say('setupnote', 'Không tự chép được. Hãy chép hết chữ ở trang vừa mở.', 'bad'); }
};
$('sheetform').addEventListener('submit', async e => {
  e.preventDefault(); const button = e.submitter; button.disabled = true; say('setupnote', 'Đang kết nối…', 'busy');
  try { await sheet.connect($('sheeturl').value, keyed()); $('sheeturl').value = ''; say('setupnote', 'Đã kết nối. Trong Google Sheet có thêm trang tính DS_KHACH.', 'ok'); }
  catch (err) { say('setupnote', err.message, 'bad'); }
  button.disabled = false;
});
$('unlink').onclick = () => { sheet.disconnect(); say('setupnote', 'Đã ngắt kết nối. Khách đã ghi vẫn còn trong Google Sheet.', 'busy'); };
$('lockform').addEventListener('submit', async e => {
  e.preventDefault(); const p = $('pass1').value;
  if (!/^\d{6}$/.test(p)) return say('setupnote', 'Mã PIN cần đúng 6 chữ số.', 'bad');
  if (p !== $('pass2').value) return say('setupnote', 'Hai lần nhập mã PIN không giống nhau.', 'bad');
  $('lockcode').value = JSON.stringify(await lockUrl(p, sheet.url())); $('lockcode').hidden = false; $('lockcode').select();
  $('pass1').value = $('pass2').value = '';
  say('setupnote', 'Đã tạo mã khóa. Chép mã trên và gửi cho người sửa trang. Không gửi kèm mã PIN.', 'ok');
});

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
    say('saved', `Đã ${navigator.standalone ? `xuất ${name}` : `tải ${name} vào thư mục Tải xuống`}, có ${n} khách mới. Mở file kiểm tra xong thì bấm ${WIPE()}.`, 'ok');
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
if (state.draft && state.draft.source !== 'edit') say('status', `Khách ở khung dưới bạn đang nhập dở từ lần trước. Không cần nữa thì bấm ${CLEAR()}.`, 'busy');
if (desktop() && !state.draft) $('paste').focus({ preventScroll: true });
if (gateUrl) { if (gateUrl !== sheet.url()) sheet.use(gateUrl, keyed()); else sheet.flush(); localStorage.setItem(KEY + '-mo', lock.data); } else { keyed(); sheet.flush(); }
