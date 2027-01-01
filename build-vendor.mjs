// Chép thư viện và file mẫu vào web/vendor. Chạy lại khi đổi phiên bản thư viện hoặc đổi file mẫu.
import fs from 'node:fs';
const nm = 'node_modules/', out = 'web/vendor/';
const b64 = (from, to) => fs.writeFileSync(out + to, `export default "${fs.readFileSync(from).toString('base64')}";\n`);
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(nm + 'zxing-wasm/dist/iife/reader/index.js', out + 'zxing.js');
fs.copyFileSync(nm + 'fflate/umd/index.js', out + 'fflate.js');
fs.copyFileSync(nm + 'tesseract.js/dist/tesseract.min.js', out + 'tesseract.js');
// tesseract.js 7.0.0 ghép nhầm dữ liệu (data) thay vì mã ngôn ngữ (code) khi nhận ngôn ngữ dạng {code, data}.
const worker = fs.readFileSync(nm + 'tesseract.js/dist/worker.min.js', 'utf8'), BUG = /\.data(\}?\)*\.join\("\+"\))/g;
if ((worker.match(BUG) || []).length !== 1) throw new Error('worker.min.js đã đổi, cần xem lại bản vá ngôn ngữ');
fs.writeFileSync(out + 'tesseract-worker.js', worker.replace(BUG, '.code$1'));
fs.copyFileSync(nm + 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js', out + 'tesseract-core.js');
b64(nm + 'zxing-wasm/dist/reader/zxing_reader.wasm', 'zxing-wasm.js');
b64(nm + '@tesseract.js-data/vie/4.0.0_best_int/vie.traineddata.gz', 'vie.js');
b64('tests/fixtures/mau.xlsx', 'template.js');
