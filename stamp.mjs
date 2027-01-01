// Gắn mã phiên bản vào đường dẫn các file trong web/index.html, để trình duyệt không dùng lại file cũ. Chạy trước mỗi lần đưa trang lên: npm run stamp
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const web = new URL('./web/', import.meta.url), page = new URL('index.html', web);
const at = f => `${f}?v=${createHash('sha256').update(fs.readFileSync(new URL(f, web))).digest('hex').slice(0, 8)}`;
export function stamped(html = fs.readFileSync(page, 'utf8')) {
  const modules = fs.readdirSync(web).filter(f => f.endsWith('.js') && f !== 'app.js').sort();
  const map = JSON.stringify({ imports: Object.fromEntries(modules.map(f => ['./' + f, './' + at(f)])) });
  return html.replace(/href="style\.css[^"]*"/, `href="${at('style.css')}"`).replace(/src="app\.js[^"]*"/, `src="${at('app.js')}"`)
    .replace(/<script type="importmap">.*?<\/script>/s, `<script type="importmap">${map}</script>`);
}
if (process.argv[1]?.endsWith('stamp.mjs')) fs.writeFileSync(page, stamped());
