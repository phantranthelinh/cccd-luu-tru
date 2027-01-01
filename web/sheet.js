// Ghi khách vào Google Sheet của người dùng. Việc chưa gửi được thì giữ lại và gửi sau; mỗi khách có mã riêng nên gửi lại không bị trùng.
export const validUrl = s => (/^https:\/\/script\.google\.com\/(?:macros|a\/macros\/[\w.-]+)\/s\/[\w-]+\/exec$/.exec((s || '').trim()) || [''])[0];

export function makeSheet({ post, load, save, show }) {
  let box = { url: '', ops: [], at: 0, ...load() }, running = null;
  const tell = state => show({ state: box.url ? state : 'off', pending: box.ops.length, at: box.at });
  const send = async (url, ops) => { const r = await post(url, { ops }); if (!r?.ok) throw new Error(r?.error || 'Google không nhận'); };
  const queue = (key, op) => { box.ops = [...box.ops.filter(o => o.key !== key), { ...op, key }]; };
  async function work() {
    while (box.url && box.ops.length) {
      const url = box.url, ops = box.ops.slice(0, 100);
      tell('sending');
      try { await send(url, ops); } catch (e) { console.error(e); return tell('failed'); }
      if (url !== box.url) continue;
      box.ops = box.ops.filter(o => !ops.includes(o)); box.at = Date.now(); save(box);
    }
    tell('ok');
  }
  const flush = () => running ??= work().finally(() => { running = null; });
  const change = async (key, op) => { if (!box.url) return tell('off'); queue(key, op); save(box); await flush(); };
  const use = (url, guests) => { box = { url, ops: [], at: 0 }; for (const g of guests) queue(g.key, { op: 'put', guest: g }); save(box); return flush(); };
  return {
    flush, use, url: () => box.url,
    put: g => change(g.key, { op: 'put', guest: g }),
    del: key => change(key, { op: 'del' }),
    async connect(text, guests) {
      const url = validUrl(text);
      if (!url) throw new Error('Đường dẫn chưa đúng. Đường dẫn cần dán bắt đầu bằng https://script.google.com và kết thúc bằng /exec.');
      try { await send(url, []); } catch (e) { console.error(e); throw new Error('Không kết nối được. Hãy xem lại bước triển khai: mục người có quyền truy cập phải là Bất kỳ ai (Anyone).'); }
      await use(url, guests);
    },
    disconnect() { box = { url: '', ops: [], at: 0 }; save(box); tell('off'); },
  };
}

// ---- Mã PIN vào trang: đường dẫn Sheet được mã hóa bằng PIN rồi mới đưa vào source.
// PIN 6 số có thể bị dò ra, nên chỉ dựa vào nó để chặn người lạ dùng trang; đường dẫn lộ ra cũng chỉ ghi được, không đọc được Sheet. ----
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), raw = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function keyFrom(password, salt, rounds) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function lockUrl(password, url, rounds = 600000) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(password, salt, rounds), new TextEncoder().encode(url));
  return { salt: b64(salt), iv: b64(iv), data: b64(data), rounds };
}
export async function unlockUrl(password, lock) {
  try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw(lock.iv) }, await keyFrom(password, raw(lock.salt), lock.rounds), raw(lock.data))); } catch { return ''; }
}
