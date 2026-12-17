// DeepSeek API Key 校验器
// 用法：node tools/check-key.mjs
// 读取顺序：环境变量 DEEPSEEK_API_KEY → 仓库根目录 deepseek-key.txt
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CANDIDATES = [
  fileURLToPath(new URL('../deepseek-console/deepseek-key.txt', import.meta.url)),
  fileURLToPath(new URL('../deepseek-key.txt', import.meta.url)),
];

function loadKey() {
  const env = (process.env.DEEPSEEK_API_KEY || '').trim();
  if (env) return { key: env, from: '环境变量 DEEPSEEK_API_KEY' };
  for (const file of CANDIDATES) {
    if (!existsSync(file)) continue;
    const raw = readFileSync(file, 'utf8');
    // 去掉 BOM、换行、引号、前缀、空格
    const cleaned = raw.replace(/^\uFEFF/, '').replace(/Bearer\s+/gi, '').replace(/["'\s\r\n]/g, '');
    if (cleaned) return { key: cleaned, from: file, rawLength: raw.length, cleanedLength: cleaned.length };
  }
  return null;
}

const mask = (k) => (k.length <= 8 ? '****' : `${k.slice(0, 4)}…${k.slice(-4)} (len=${k.length})`);

const found = loadKey();
if (!found) {
  console.error('❌ 没找到 Key。请把 Key 单独一行写进：' + KEY_FILE);
  process.exit(1);
}

const { key } = found;
console.log(`来源: ${found.from}`);
console.log(`Key : ${mask(key)}`);
if (found.rawLength !== undefined && found.rawLength !== found.cleanedLength) {
  console.log(`⚠ 原始文件 ${found.rawLength} 字符，清洗后 ${found.cleanedLength} 字符（含空白/引号/前缀，已自动去掉）`);
}

// 常见形态检查：DeepSeek 的 key 形如 sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
if (!/^sk-[A-Za-z0-9]{16,}$/.test(key)) {
  console.warn('⚠ 形态可疑：DeepSeek 的 Key 通常是 sk- 开头 + 一串字母数字。请确认复制的是「API Key」而不是「Key ID/名称」，且没有截断。');
}

try {
  const res = await fetch('https://api.deepseek.com/models', {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
  });
  const body = await res.text();
  console.log(`\nHTTP ${res.status}`);
  if (res.ok) {
    let models = [];
    try { models = (JSON.parse(body).data || []).map((m) => m.id); } catch (_) {}
    console.log('✅ Key 有效');
    if (models.length) console.log('可用模型: ' + models.join(', '));
  } else {
    console.error('❌ Key 不可用');
    console.error(body.slice(0, 400));
    if (res.status === 401) console.error('→ 401 = 这个 Key 不存在/已被删除/复制不完整。去 platform.deepseek.com → API Keys 重新建一个。');
    if (res.status === 402) console.error('→ 402 = Key 有效但账户余额不足，去充值。');
  }
} catch (e) {
  console.error('❌ 请求失败（网络/代理问题）：' + e.message);
}
