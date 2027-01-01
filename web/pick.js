// Ô chọn có chỗ gõ để tìm, dùng cho danh sách dài. <select> vẫn giữ giá trị, ở đây chỉ thay phần danh sách xổ xuống.
const exact = s => s.normalize('NFD').toLowerCase(), plain = s => exact(s).replace(/\p{M}/gu, '').replace(/đ/g, 'd');
const words = s => s.split(/[^\p{L}\p{M}\d]+/u).filter(Boolean), squash = s => words(s).join('');
const bare = s => s.normalize('NFC').trim().replace(/^(?:tp\.?|thành phố|thanh pho)\s*(?=.)/i, '');

// Xếp theo độ khớp: đầu tên đúng dấu, đầu tên trọn chữ (tan: Tân trước Tăng), đầu tên, chữ bên trong tên, rồi mới tới chữ "phường", "xã" trong ngoặc.
// Gõ tắt (hcm, hn) chỉ xét khi không có gì khớp, để khỏi lẫn nơi không liên quan.
export function search(items, text) {
  const q = bare(text), parts = words(plain(q)), key = parts.join('');
  if (!key) return items;
  const within = s => { const all = words(plain(s)); return parts.every(p => all.some(w => w.startsWith(p))); };
  const nameOf = i => bare(i.label.replace(/\s*\(.*$/, ''));
  const rank = i => {
    const name = nameOf(i), all = words(plain(name));
    return squash(exact(name)).startsWith(squash(exact(q))) ? 0 : parts.every((p, n) => p === all[n]) ? 1 : all.join('').startsWith(key) ? 2 : within(name) ? 3 : within(i.label) ? 4 : 5;
  };
  const found = items.map(i => [rank(i), i]).filter(([r]) => r < 5).sort((a, b) => a[0] - b[0]).map(([, i]) => i);
  return found.length || key.length < 2 ? found : items.filter(i => words(plain(nameOf(i))).map(w => w[0]).join('').startsWith(key));
}

let dialog, input, list, select, shown = [], active = 0;
const phone = () => matchMedia('(max-width:600px)').matches;

function build() {
  dialog = document.createElement('dialog'); dialog.id = 'picker';
  dialog.innerHTML = `<div class="find"><input type="text" role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls="picklist" autocomplete="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" placeholder="Gõ để tìm, không cần dấu">
    <button type="button" tabindex="-1" title="Đóng" aria-label="Đóng"><svg aria-hidden="true"><use href="#i-clear"/></svg></button></div><div id="picklist" role="listbox"></div><p role="status"></p>`;
  document.body.append(dialog);
  input = dialog.querySelector('input'); list = dialog.querySelector('#picklist');
  dialog.querySelector('button').onclick = () => dialog.close();
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
  input.addEventListener('input', () => show());
  input.addEventListener('keydown', e => {
    if (e.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (step) { e.preventDefault(); mark(Math.max(0, Math.min(shown.length - 1, active + step))); }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown[active]) choose(shown[active]); }
    else if (e.key === 'Tab') dialog.close(); // trả con trỏ về ô chọn rồi sang ô kế tiếp như bình thường
  });
  list.addEventListener('mousedown', e => e.preventDefault()); // giữ con trỏ ở ô tìm, bàn phím điện thoại không bị sập giữa chừng
  list.addEventListener('click', e => { const at = [...list.children].indexOf(e.target.closest('[role=option]')); if (at >= 0) choose(shown[at]); });
  addEventListener('scroll', place, { passive: true }); addEventListener('resize', place);
  visualViewport?.addEventListener('resize', place); visualViewport?.addEventListener('scroll', place);
}
// Máy tính: nằm ngay dưới ô chọn, thiếu chỗ thì lên trên. Điện thoại: sát mép trên, chỉ cao tới bàn phím.
function place() {
  if (!dialog.open) return;
  const s = dialog.style, view = visualViewport;
  if (phone()) { s.left = s.bottom = s.width = ''; s.top = `${(view?.offsetTop || 0) + 8}px`; s.maxHeight = `${(view?.height || innerHeight) - 16}px`; return; }
  const r = select.getBoundingClientRect(), width = Math.max(r.width, 320), below = innerHeight - r.bottom - 12, up = below < 260 && r.top > below;
  s.width = `${width}px`; s.left = `${Math.max(8, Math.min(r.left, document.documentElement.clientWidth - width - 8))}px`;
  s.top = up ? 'auto' : `${r.bottom + 4}px`; s.bottom = up ? `${innerHeight - r.top + 4}px` : 'auto';
  s.maxHeight = `${Math.min(400, up ? r.top - 12 : below)}px`;
}
function mark(at) {
  list.children[active]?.classList.remove('on'); active = at;
  const row = list.children[at]; row?.classList.add('on'); row?.scrollIntoView({ block: 'nearest' });
  if (row) input.setAttribute('aria-activedescendant', row.id); else input.removeAttribute('aria-activedescendant');
}
function show() {
  const all = [...select.options].filter(o => o.value).map(o => ({ value: o.value, label: o.label })), typed = input.value.trim();
  shown = search(all, typed);
  if (!typed && select.value) shown = [{ value: '', label: 'Bỏ chọn' }, ...shown];
  list.replaceChildren(...shown.map((i, n) => {
    const row = document.createElement('div'); row.id = `pick-${n}`; row.role = 'option'; row.textContent = i.label;
    row.ariaSelected = String(!!i.value && i.value === select.value); row.classList.toggle('none', !i.value); return row;
  }));
  dialog.querySelector('p').textContent = shown.length ? '' : 'Không tìm thấy. Thử gõ ít chữ hơn.';
  list.scrollTop = 0; mark(typed ? 0 : Math.max(0, shown.findIndex(i => i.value && i.value === select.value)));
}
function choose({ value }) {
  const target = select; dialog.close();
  if (target.value === value) return;
  target.value = value;
  for (const type of ['input', 'change']) target.dispatchEvent(new Event(type, { bubbles: true }));
}
function open(target) {
  if (target.disabled || dialog?.open) return;
  if (!dialog) build();
  select = target; input.value = ''; input.ariaLabel = `Tìm ${target.labels[0].textContent.toLowerCase()}`;
  // Đóng bảng thì trình duyệt trả con trỏ về ô đang chọn lúc mở. Điện thoại thì bỏ chọn trước, để khỏi bật lại bàn phím hay danh sách gốc.
  if (matchMedia('(hover: hover)').matches) target.focus({ preventScroll: true }); else document.activeElement?.blur();
  dialog.showModal(); place(); show(); input.focus({ preventScroll: true });
}

export function searchable(target) {
  if (!window.HTMLDialogElement) return; // máy cũ: vẫn dùng danh sách gốc
  const box = document.createElement('span'); box.className = 'pick'; target.replaceWith(box); box.append(target);
  box.addEventListener('click', () => open(target));
  target.labels[0].addEventListener('click', e => { e.preventDefault(); open(target); });
  target.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey && !e.key.startsWith('Arrow')) return;
    if ([' ', 'Enter', 'ArrowDown', 'ArrowUp', 'F4'].includes(e.key)) { e.preventDefault(); open(target); }
    else if (e.key.length === 1) open(target); // không chặn phím, để chữ vừa gõ rơi vào ô tìm
  });
}
