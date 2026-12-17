// 视频流稳定性探测：分片请求 + 完整请求，判断是 CDN 侧断流还是本地链路
// 用法：node tools/probe-stream.mjs "<mp4 url>"
const url = process.argv[2];
if (!url) { console.error('用法: node tools/probe-stream.mjs "<url>"'); process.exit(1); }

const u = new URL(url);
console.log('主机:', u.host, '| 路径:', u.pathname.slice(0, 50));
const at = u.searchParams.get('at_');
if (at) {
  const t = Number(at) > 1e12 ? Number(at) : Number(at) * 1000;
  console.log('令牌到期:', new Date(t).toLocaleString(), t > Date.now() ? '(有效)' : '(已过期)');
}

async function ranged(label, start, end, extraHeaders = {}) {
  const t0 = Date.now();
  try {
    const res = await fetch(url, { headers: { Range: `bytes=${start}-${end}`, Referer: 'https://mooc1.chaoxing.com/', ...extraHeaders } });
    const declared = res.headers.get('content-length');
    const cr = res.headers.get('content-range');
    const ct = res.headers.get('content-type');
    let got = 0;
    try {
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        got += value.length;
        if (got > 8 * 1024 * 1024) { reader.cancel(); break; }
      }
    } catch (e) {
      console.log(`[${label}] 读取中断: ${e.message}  已收 ${got} 字节  声明 ${declared}`);
      return false;
    }
    const ms = Date.now() - t0;
    const ok = String(declared) === String(got) || /bytes .*\/(\d+)/.test(cr || '');
    console.log(`[${label}] HTTP ${res.status} type=${ct} 声明长度=${declared} 实收=${got} ${String(declared) === String(got) ? '✓一致' : '✗不一致'}  ${ms}ms  ${cr || ''}`);
    return String(declared) === String(got);
  } catch (e) {
    console.log(`[${label}] 请求失败(${Date.now() - t0}ms): ${e.message}`);
    return false;
  }
}

// 1. 小分片，连打 3 次，看稳定性
for (let i = 1; i <= 3; i++) await ranged(`分片${i} 0-1MB`, 0, 1048575);
// 2. 更深的偏移，模拟拖动/续播
await ranged('偏移 10MB', 10 * 1024 * 1024, 11 * 1024 * 1024 - 1);
// 3. 不带 Range 的完整请求（浏览器后段报错那种），只看头部
try {
  const t0 = Date.now();
  const ctl = new AbortController();
  const res = await fetch(url, { headers: { Referer: 'https://mooc1.chaoxing.com/' }, signal: ctl.signal });
  console.log(`[完整请求] HTTP ${res.status} content-length=${res.headers.get('content-length')} accept-ranges=${res.headers.get('accept-ranges')} (${Date.now() - t0}ms)`);
  ctl.abort();
} catch (e) {
  console.log('[完整请求] 失败: ' + e.message);
}
