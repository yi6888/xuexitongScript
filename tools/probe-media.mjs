// 诊断学习通视频源是否真的可下载
// 用法：node tools/probe-media.mjs "<currentSrc>"
const url = process.argv[2];
if (!url) {
  console.error('用法: node tools/probe-media.mjs "<视频地址>"');
  process.exit(1);
}

async function probe(label, headers) {
  try {
    const res = await fetch(url, { headers, redirect: 'follow' });
    const ct = res.headers.get('content-type') || '(无)';
    const len = res.headers.get('content-length') || '?';
    const acceptRanges = res.headers.get('accept-ranges') || '?';
    let preview = '';
    if (res.status === 200) {
      const buf = Buffer.from(await res.arrayBuffer());
      preview = `  首 16 字节: ${buf.subarray(0, 16).toString('hex')}`;
      if (/text|html|json/i.test(ct)) preview += `\n  正文前 120 字: ${buf.subarray(0, 120).toString('utf8').replace(/\s+/g, ' ')}`;
    }
    console.log(`[${label}] HTTP ${res.status}  content-type=${ct}  length=${len}  ranges=${acceptRanges}${preview ? '\n' + preview : ''}`);
  } catch (e) {
    console.log(`[${label}] 请求失败: ${e.message}`);
  }
}

console.log('目标: ' + url.slice(0, 130) + (url.length > 130 ? '…' : ''));
const exp = new URL(url).searchParams.get('at_');
if (exp) {
  const t = Number(exp) > 1e12 ? Number(exp) : Number(exp) * 1000;
  console.log(`令牌过期时间: ${new Date(t).toLocaleString()}  ${t > Date.now() ? '(未过期)' : '(已过期!)'}`);
}
await probe('无 Referer', { Range: 'bytes=0-1023' });
await probe('带 Referer', { Range: 'bytes=0-1023', Referer: 'https://mooc1.chaoxing.com/' });
