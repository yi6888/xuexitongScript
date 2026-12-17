// 服务守护进程：每 30 秒检查两个本地服务，挂了自动重启
// 启动：node tools/watchdog.mjs   （可后台常驻）
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, statSync, writeFileSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { connect } from 'node:net';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const NODE = process.execPath;
const LOG = ROOT + 'watchdog.log';
const WATCH_LOG = ROOT + 'watch.log';

const TARGETS = [
  { name: 'bridge', port: 37842, script: 'serve-script.mjs', cwd: ROOT },
  { name: 'deepseek', port: 37841, script: 'deepseek-local.mjs', cwd: ROOT + 'deepseek-console' },
];

// 单实例锁：同一时间只允许一个 watchdog 在跑
const LOCK = ROOT + 'watchdog.pid';
try {
  if (existsSync(LOCK)) {
    const oldPid = Number(readFileSync(LOCK, 'utf8').trim());
    let alive = false;
    if (oldPid && oldPid !== process.pid) {
      try { process.kill(oldPid, 0); alive = true; } catch (e) { alive = e.code === 'EPERM'; }
    }
    if (alive) { console.log(`watchdog already running (pid=${oldPid}), exit`); process.exit(0); }
  }
  writeFileSync(LOCK, String(process.pid), 'utf8');
  process.on('exit', () => { try { unlinkSync(LOCK); } catch (_) {} });
} catch (_) {}

const log = (msg) => {
  const line = `[${new Date().toLocaleString()}] ${msg}`;
  console.log(line);
  try { appendFileSync(LOG, line + '\n', 'utf8'); } catch (_) {}
};

const probe = (port) =>
  new Promise((resolve) => {
    const sock = connect({ host: '127.0.0.1', port }, () => { sock.end(); resolve(true); });
    sock.on('error', () => resolve(false));
    sock.setTimeout(3000, () => { sock.destroy(); resolve(false); });
  });

const started = new Map();

function start(name, script, cwd) {
  if (!existsSync(cwd + '/' + script) && !existsSync(cwd + '\\' + script)) {
    log(`${name}: 脚本不存在 ${cwd}/${script}`);
    return;
  }
  try {
    const child = spawn(NODE, [script], { cwd, detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    started.set(name, Date.now());
    log(`${name}: 已拉起 pid=${child.pid}`);
  } catch (e) {
    log(`${name}: 拉起失败 ${e.message}`);
  }
}

// watch.log 体积控制：超过 4MB 就截断保留尾部
function trimWatchLog() {
  try {
    if (!existsSync(WATCH_LOG)) return;
    const size = statSync(WATCH_LOG).size;
    if (size < 4 * 1024 * 1024) return;
    const lines = readFileSync(WATCH_LOG, 'utf8').trim().split('\n');
    const keep = lines.slice(-2000).join('\n') + '\n';
    writeFileSync(WATCH_LOG + '.old', lines.join('\n') + '\n', 'utf8');
    writeFileSync(WATCH_LOG, keep, 'utf8');
    log(`watch.log 已截断，保留最后 ${Math.min(2000, lines.length)} 行`);
  } catch (_) {}
}

let ticks = 0;
async function tick() {
  ticks++;
  for (const t of TARGETS) {
    const alive = await probe(t.port);
    if (!alive) {
      const justStarted = started.get(t.name);
      if (justStarted && Date.now() - justStarted < 60000) {
        log(`${t.name}: 端口 ${t.port} 未就绪（60s 内刚拉起，继续等）`);
        continue;
      }
      log(`${t.name}: 端口 ${t.port} 不通，正在重启`);
      start(t.name, t.script, t.cwd);
    }
  }
  if (ticks % 20 === 0) trimWatchLog();   // 每 10 分钟
}

log('watchdog 启动：守护 37842(桥) 与 37841(DeepSeek)');
tick();
setInterval(tick, 30000);
