// 本地桥服务：脚本注入 + 答题反代 + 状态上报
// 启动：node serve-script.mjs
// 页面里用：
//   fetch('http://127.0.0.1:37842/xt.js').then(r=>r.text()).then(eval)        刷课主脚本
//   fetch('http://127.0.0.1:37842/popquiz.js').then(r=>r.text()).then(eval)   弹题应答
//   fetch('http://127.0.0.1:37842/nightwatch.js').then(r=>r.text()).then(eval) 夜间看护
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, appendFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';

const PORT = 37842;
const here = (p) => fileURLToPath(new URL(p, import.meta.url));

const FILES = {
  '/': { path: here('./v3_optimized.js'), type: 'application/javascript; charset=utf-8' },
  '/v3.js': { path: here('./v3_optimized.js'), type: 'application/javascript; charset=utf-8' },
  '/v3_optimized.js': { path: here('./v3_optimized.js'), type: 'application/javascript; charset=utf-8' },
  '/quiz-dump.js': { path: here('./tools/quiz-dump.js'), type: 'application/javascript; charset=utf-8' },
  '/quiz-fill.js': { path: here('./tools/quiz-fill.js'), type: 'application/javascript; charset=utf-8' },
  '/xt.js': { path: here('./deepseek-console/xuexitong-console.js'), type: 'application/javascript; charset=utf-8' },
  '/popquiz.js': { path: here('./tools/popquiz.js'), type: 'application/javascript; charset=utf-8' },
  '/nightwatch.js': { path: here('./tools/nightwatch.js'), type: 'application/javascript; charset=utf-8' },
};

const CONSOLE_SCRIPT = here('./deepseek-console/xuexitong-console.js');
const DEEPSEEK_SERVICE = 'http://127.0.0.1:37841/answer';
const QUIZ_FILE = here('./quiz-latest.json');
const ANSWERS_FILE = here('./answers.json');
const WATCH_LOG = here('./watch.log');
const UI_FILE = here('./ui.html');
const KEY_FILE = here('./deepseek-console/deepseek-key.txt');
const WATCHDOG_LOG = here('./watchdog.log');
const REPORT_FILE = here('./night-report.md');

const probePort = (port) =>
  new Promise((resolve) => {
    const sock = connect({ host: '127.0.0.1', port }, () => { sock.end(); resolve(true); });
    sock.on('error', () => resolve(false));
    sock.setTimeout(2000, () => { sock.destroy(); resolve(false); });
  });

const tailLines = (file, n) => {
  try {
    return readFileSync(file, 'utf8').trim().split('\n').slice(-n);
  } catch (_) {
    return [];
  }
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Private-Network': 'true',
  'Cache-Control': 'no-store',
};

const send = (res, code, type, body) => {
  res.writeHead(code, { ...CORS, 'Content-Type': type });
  res.end(body);
};

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });

const server = createServer(async (req, res) => {
  const url = (req.url || '').split('?')[0];
  const stamp = new Date().toLocaleTimeString();

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }

  // 抓到的题目落盘
  if (req.method === 'POST' && url === '/quiz') {
    try {
      const payload = JSON.parse((await readBody(req)).toString('utf8'));
      writeFileSync(QUIZ_FILE, JSON.stringify(payload, null, 2), 'utf8');
      const items = payload.items || [];
      console.log(`[${stamp}] POST /quiz 收题 ${items.length} 道 (${payload.title || ''})`);
      send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ ok: true, saved: items.length }));
    } catch (e) {
      send(res, 400, 'application/json; charset=utf-8', JSON.stringify({ ok: false, error: e.message }));
    }
    return;
  }

  // 答题反代：页面 → 桥(37842) → DeepSeek 服务(37841)，令牌由桥补
  if (req.method === 'POST' && (url === '/answer' || url === '/answer/')) {
    try {
      const m = readFileSync(CONSOLE_SCRIPT, 'utf8').match(/const LOCAL_TOKEN = '([^']*)'/);
      const token = m && m[1];
      if (!token) {
        send(res, 503, 'application/json; charset=utf-8', JSON.stringify({ error: '拿不到令牌，先启动 deepseek-local.mjs' }));
        return;
      }
      const upstream = await fetch(DEEPSEEK_SERVICE, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Xuexitong-Token': token,
          Origin: 'https://mooc1.chaoxing.com',
        },
        body: await readBody(req),
        signal: AbortSignal.timeout(240000),
      });
      const body = await upstream.text();
      console.log(`[${stamp}] POST /answer -> ${upstream.status}  ${body.slice(0, 100)}`);
      send(res, upstream.status, 'application/json; charset=utf-8', body);
    } catch (e) {
      console.error(`[${stamp}] POST /answer 失败: ${e.message}`);
      send(res, 502, 'application/json; charset=utf-8', JSON.stringify({ error: e.message }));
    }
    return;
  }

  // 夜间看护上报状态（JSONL 追加）
  if (req.method === 'POST' && url === '/watch') {
    try {
      const rec = { at: new Date().toISOString(), ...JSON.parse((await readBody(req)).toString('utf8')) };
      appendFileSync(WATCH_LOG, JSON.stringify(rec) + '\n', 'utf8');
      // 大于 4MB 时只保留最后 2000 行（不依赖 watchdog 也能自控体积）
      try {
        if (statSync(WATCH_LOG).size > 4 * 1024 * 1024) {
          const lines = readFileSync(WATCH_LOG, 'utf8').trim().split('\n');
          writeFileSync(WATCH_LOG, lines.slice(-2000).join('\n') + '\n', 'utf8');
        }
      } catch (_) {}
      send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ ok: true }));
    } catch (e) {
      send(res, 400, 'application/json; charset=utf-8', JSON.stringify({ ok: false, error: e.message }));
    }
    return;
  }

  // 手工题库桥的答案
  if (url === '/answers') {
    if (!existsSync(ANSWERS_FILE)) {
      send(res, 404, 'application/json; charset=utf-8', JSON.stringify({ ok: false, error: 'answers.json 还没生成' }));
      return;
    }
    const body = readFileSync(ANSWERS_FILE, 'utf8');
    send(res, 200, 'application/json; charset=utf-8', body);
    return;
  }

  // ---- 可视化控制台 ----
  if (req.method === 'GET' && url === '/health') {
    send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ ok: true, ts: Date.now() }));
    return;
  }

  if (req.method === 'GET' && (url === '/ui' || url === '/ui/')) {
    try {
      const html = readFileSync(UI_FILE, 'utf8');
      res.writeHead(200, { ...CORS, 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    } catch (e) {
      send(res, 500, 'text/plain; charset=utf-8', 'ui.html 读取失败: ' + e.message);
    }
    return;
  }

  if (req.method === 'GET' && url === '/api/status') {
    const deepseek = await probePort(37841);
    let keyOk = false, keyMask = '';
    try {
      const key = readFileSync(KEY_FILE, 'utf8').trim().replace(/^\uFEFF/, '').replace(/Bearer\s+/gi, '').replace(/["'\s\r\n]/g, '');
      if (key) { keyMask = key.slice(0, 4) + '…' + key.slice(-4); keyOk = /^sk-[A-Za-z0-9]{16,}$/.test(key); }
    } catch (_) {}
    const watch = tailLines(WATCH_LOG, 60).reverse()
      .map((l) => { try { return JSON.parse(l); } catch (_) { return null; } })
      .filter(Boolean)
      .map((w) => {
        let chapter = '';
        try { chapter = new URL(w.url).searchParams.get('chapterId') || ''; } catch (_) {}
        return { ...w, chapter };
      });
    send(res, 200, 'application/json; charset=utf-8', JSON.stringify({
      ok: true,
      deepseek,
      keyOk,
      keyMask,
      watch: watch.slice(0, 20),
      watchdogTail: tailLines(WATCHDOG_LOG, 8),
      reportTail: tailLines(REPORT_FILE, 8),
    }));
    return;
  }

  if (req.method === 'POST' && url === '/api/start-deepseek') {
    try {
      if (await probePort(37841)) {
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify({ ok: true, already: true }));
        return;
      }
      const child = spawn(process.execPath, ['deepseek-local.mjs'], {
        cwd: here('./deepseek-console'),
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
      await new Promise((r) => setTimeout(r, 2500));
      const up = await probePort(37841);
      send(res, up ? 200 : 500, 'application/json; charset=utf-8', JSON.stringify({
        ok: up,
        error: up ? '' : '启动后 37841 仍未监听（检查 Key 文件或服务窗口输出）',
      }));
    } catch (e) {
      send(res, 500, 'application/json; charset=utf-8', JSON.stringify({ ok: false, error: e.message }));
    }
    return;
  }

  if (req.method === 'POST' && url === '/api/test-answer') {
    try {
      const m = readFileSync(CONSOLE_SCRIPT, 'utf8').match(/const LOCAL_TOKEN = '([^']*)'/);
      const token = m && m[1];
      if (!token) {
        send(res, 503, 'application/json; charset=utf-8', JSON.stringify({ error: '拿不到令牌，先启动 DeepSeek 服务' }));
        return;
      }
      const payload = {
        questions: [{
          id: 1, type: '单选题', question: '1+1 等于几？',
          options: [{ letter: 'A', text: '1' }, { letter: 'B', text: '2' }],
        }],
      };
      const up = await fetch('http://127.0.0.1:37841/answer', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Xuexitong-Token': token,
          Origin: 'https://mooc1.chaoxing.com',
        },
        body: JSON.stringify(payload),
      });
      const body = await up.text();
      send(res, up.status, 'application/json; charset=utf-8', body);
    } catch (e) {
      send(res, 502, 'application/json; charset=utf-8', JSON.stringify({ error: e.message }));
    }
    return;
  }

  const f = FILES[url];
  if (f && req.method === 'GET') {
    try {
      const body = readFileSync(f.path, 'utf8');
      console.log(`[${stamp}] GET ${url} -> ${body.length} 字符`);
      send(res, 200, f.type, body);
    } catch (e) {
      send(res, 500, 'text/plain; charset=utf-8', 'read failed: ' + e.message);
    }
    return;
  }

  send(res, 404, 'text/plain; charset=utf-8', 'not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`bridge ready: http://127.0.0.1:${PORT}/`);
  console.log('  /xt.js         刷课主脚本');
  console.log('  /popquiz.js    视频弹题应答');
  console.log('  /nightwatch.js 夜间看护');
  console.log('  POST /answer   答题反代 → 37841');
  console.log('  POST /watch    状态上报 → watch.log');
});
