// 自检：直接向本地答题服务发一道题，验证 Key + 模型 + 链路
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const scriptPath = fileURLToPath(new URL('../deepseek-console/xuexitong-console.js', import.meta.url));
const token = (readFileSync(scriptPath, 'utf8').match(/const LOCAL_TOKEN = '([^']*)'/) || [])[1];
if (!token) {
  console.error('❌ xuexitong-console.js 里没有 LOCAL_TOKEN，先启动 deepseek-local.mjs');
  process.exit(1);
}

const payload = {
  questions: [
    {
      id: 1,
      type: '单选题',
      question: '进入高校实验室前，安全责任的第一承担者是？',
      options: [
        { letter: 'A', text: '实验室管理员' },
        { letter: 'B', text: '进入实验室的每个人自己' },
        { letter: 'C', text: '任课教师' },
      ],
    },
    {
      id: 2,
      type: '判断题',
      question: '实验结束后可以不清洗玻璃器皿，直接离开实验室。',
      options: [
        { letter: 'A', text: '正确' },
        { letter: 'B', text: '错误' },
      ],
    },
  ],
};

const t0 = Date.now();
const res = await fetch('http://127.0.0.1:37841/answer', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Xuexitong-Token': token,
    Origin: 'https://mooc1.chaoxing.com',
  },
  body: JSON.stringify(payload),
});
const text = await res.text();
console.log(`HTTP ${res.status}  耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s`);
try {
  const data = JSON.parse(text);
  if (res.ok) {
    console.log('✅ 答题链路打通');
    (data.answers || []).forEach((a) => console.log(`  第${a.id}题 → ${[].concat(a.letters || a.letter || a.answer).join('')}`));
  } else {
    console.error('❌ 失败: ' + (data.error || text));
  }
} catch (_) {
  console.log(text.slice(0, 400));
}
