(function xuexitongMain() {
const PAGE = window;
const $ = (...args) => PAGE.jQuery(...args);
const APP_KEY = '__xuexitongConsoleDeepSeek';
const BOOT_TIMER_KEY = '__xuexitongConsoleDeepSeekBootTimer';
const LOCAL_URL = 'http://127.0.0.1:37841';
const BRIDGE_URL = 'http://127.0.0.1:37842';
const LOCAL_TOKEN = '__LOCAL_TOKEN__';
const startedByKeeper = PAGE.__xuexitongAutoInjected === true;
delete PAGE.__xuexitongAutoInjected;
if (!/^https:\/\/([a-z0-9-]+\.)*chaoxing\.com$/i.test(location.origin) ||
!location.pathname.includes('/mycourse/studentstudy')) {
console.error('请在学习通课程播放页的控制台执行本脚本');
return;
}
if (LOCAL_TOKEN === '__LOCAL_TOKEN__') {
console.error('请先启动 DeepSeek 本地服务，再复制更新后的 xuexitong-console.js');
return;
}

const previousApp = PAGE[APP_KEY];
if (previousApp && typeof previousApp.destroy === 'function') {
previousApp.destroy();
}
if (PAGE.__xuexitongPlayerV3 && typeof PAGE.__xuexitongPlayerV3.destroy === 'function') {
PAGE.__xuexitongPlayerV3.destroy();
}
if (PAGE.__xuexitongPlayerV4DeepSeek && typeof PAGE.__xuexitongPlayerV4DeepSeek.destroy === 'function') {
PAGE.__xuexitongPlayerV4DeepSeek.destroy();
}
if (PAGE[BOOT_TIMER_KEY]) {
clearInterval(PAGE[BOOT_TIMER_KEY]);
PAGE[BOOT_TIMER_KEY] = null;
}
if (!startedByKeeper) installNavigationKeeper();
// 走桥服务探活：桥每次请求都会从磁盘读取最新令牌，DeepSeek 服务重启后也不会因为旧令牌失效
fetch(`${BRIDGE_URL}/health`, {
signal: AbortSignal.timeout(5000),
}).then((response) => {
if (!response.ok) throw new Error(`HTTP ${response.status}`);
console.log('DeepSeek 本地服务已连接');
if (typeof PAGE.jQuery === 'undefined') {
const script = document.createElement('script');
script.src = 'https://code.jquery.com/jquery-3.6.0.min.js';
script.type = 'text/javascript';
script.onload = function () {
console.log('jQuery loaded.');
waitForCoursePage();
};
script.onerror = () => console.error('jQuery 加载失败，脚本无法启动');
document.head.appendChild(script);
} else {
waitForCoursePage();
}
}).catch((error) => console.error('DeepSeek 本地服务不可用，请先启动服务并检查 Edge 本地网络权限:', error));

function installNavigationKeeper() {
let keeper;
try {
keeper = PAGE.open('', 'xuexitongConsoleKeeper', 'width=360,height=150');
if (!keeper) throw new Error('浏览器阻止了辅助窗口');
keeper.document.title = '学习通自动任务辅助窗口';
keeper.document.body.innerHTML = '<p style="font:16px sans-serif;padding:12px">学习通自动任务正在运行。请保持此窗口打开；课程页整页跳转后，它会重新启动脚本。</p>';
keeper.__xuexitongSource = `(${xuexitongMain.toString()})();`;
keeper.__xuexitongLastUrl = location.href;
keeper.__xuexitongLastInjectionAt = Date.now();
if (!keeper.__xuexitongKeeperTimer) {
keeper.eval(`window.__xuexitongKeeperTimer = setInterval(function () {
                    try {
                        var page = window.opener;
                        if (!page || page.closed) { clearInterval(window.__xuexitongKeeperTimer); window.close(); return; }
                        if (!/^https:\\/\\/([a-z0-9-]+\\.)*chaoxing\\.com\\/mycourse\\/studentstudy/i.test(page.location.href)) return;
                        if (page.location.href !== window.__xuexitongLastUrl) {
                            window.__xuexitongLastUrl = page.location.href;
                            window.__xuexitongLastInjectionAt = Date.now() - 30000;
                        }
                        if (page.document.readyState !== 'complete' || !page.document.querySelector('#coursetree')) return;
                        if (page.__xuexitongConsoleDeepSeek || page.__xuexitongConsoleDeepSeekBootTimer) return;
                        if (Date.now() - window.__xuexitongLastInjectionAt < 30000) return;
                        window.__xuexitongLastInjectionAt = Date.now();
                        page.__xuexitongAutoInjected = true;
                        fetch('http://127.0.0.1:37842/xt.js?ts=' + Date.now()).then(function (r) { return r.text(); }).then(function (code) {
                            if (page.closed || page.__xuexitongConsoleDeepSeek) return;
                            page.eval(code);
                        }).catch(function () {
                            try { page.eval(window.__xuexitongSource); } catch (_) {}
                        });
                    } catch (error) {
                        if (Date.now() - (window.__xuexitongLastErrorAt || 0) > 30000) {
                            window.__xuexitongLastErrorAt = Date.now();
                            window.document.body.textContent = '整页跳转后的自动恢复遇到错误：' + error.message;
                            console.warn('学习通整页跳转后的自动恢复暂不可用:', error);
                        }
                    }
                }, 1000);`);
}
keeper.blur();
PAGE.focus();
console.log('整页跳转辅助窗口已启动；请保持它打开');
} catch (error) {
console.warn('整页跳转后无法自动重新启动脚本；请允许此站点打开弹出窗口，或在新页面重新粘贴脚本。', error);
}
}
function waitForCoursePage() {
let attempts = 0;
const maxAttempts = 20;
PAGE[BOOT_TIMER_KEY] = setInterval(() => {
if ($('#coursetree').length > 0) {
clearInterval(PAGE[BOOT_TIMER_KEY]);
PAGE[BOOT_TIMER_KEY] = null;
initializePlayer();
return;
}
attempts++;
if (attempts >= maxAttempts) {
clearInterval(PAGE[BOOT_TIMER_KEY]);
PAGE[BOOT_TIMER_KEY] = null;
console.error('%c脚本启动超时：未检测到课程目录（#coursetree）。请确认当前处于课程播放页。', 'color:#F44336;font-weight:bold');
}
}, 1000);
}
function attachQuizAutomation(app) {
const attemptedQuizzes = new Set();
let quizBusy = false;
let stopped = false;
const originalDestroy = app.destroy.bind(app);
app.destroy = function () {
stopped = true;
originalDestroy();
};

const clean = (value) => String(value || '').replace(/\s+/g, ' ').trim();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const visible = (el) => Boolean(el && el.isConnected && el.getClientRects().length &&
el.ownerDocument.defaultView.getComputedStyle(el).visibility !== 'hidden');
const kindPattern = /[\[【](单选题|多选题|判断题)[\]】]/;

function courseDocuments() {
const result = [];
const visit = (doc, depth) => {
if (!doc || depth > 3 || result.includes(doc)) return;
result.push(doc);
for (const frame of doc.querySelectorAll('iframe')) {
try { visit(frame.contentDocument, depth + 1); } catch (_) { /* cross origin */ }
}
};
visit(document, 0);
return result;
}

function quizCompleted() {
const scoreShown = courseDocuments().some((doc) => {
const text = clean(doc.body?.innerText);
const hasGrade = /本次成绩\s*\d+(?:\.\d+)?\s*分/.test(text);
return hasGrade && (/章节测验\s*已完成/.test(text) || /我的答案\s*[:：]/.test(text));
});
if (scoreShown) return true;
const cardsFrame = Array.from(document.querySelectorAll('iframe[src*="/knowledge/cards"]'))
.find((frame) => frame.getClientRects().length > 0);
const isQuizStep = cardsFrame && new URL(cardsFrame.getAttribute('src'), location.href).searchParams.get('num') === '1';
return Boolean(isQuizStep && document.querySelector('.posCatalog_active .icon_Completed'));
}

function optionElements(card) {
const labels = Array.from(card.querySelectorAll('span,div,label,li,p,b,i,strong,a'))
.filter((el) => /^[A-H]$/.test(clean(el.textContent)) &&
!Array.from(el.children).some((child) => /^[A-H]$/.test(clean(child.textContent))));
const found = new Map();
for (const label of labels) {
const letter = clean(label.textContent);
if (found.has(letter)) continue;
let target = label;
for (let n = 0; n < 5; n++) {
const parent = target.parentElement;
if (!parent || parent === card) break;
const otherLetters = Array.from(parent.querySelectorAll('span,div,label,li,p,b,i,strong,a'))
.filter((el) => /^[A-H]$/.test(clean(el.textContent)) && el !== label);
if (otherLetters.some((el) => !el.contains(label) && !label.contains(el))) break;
target = parent;
if (clean(target.innerText).length > 1) break;
}
const text = clean(target.innerText).replace(new RegExp(`^${letter}[.、．]?\\s*`), '');
if (text) found.set(letter, { letter, text, element: target });
}
// 兜底1：字母与文字混在同一节点（判断题常见 "A 对" / "B 错"，字母不是独立元素）
if (!found.size) {
const cands = Array.from(card.querySelectorAll('li,label,p,div,span'));
for (const el of cands) {
const t = clean(el.innerText);
if (!t || t.length > 200) continue;
const m = t.match(/^([A-H])\s*[.、．)）]?\s*([\s\S]+)$/);
if (!m) continue;
if (clean(m[2]).length === 0) continue;
if (Array.from(el.querySelectorAll('*')).some((c) => /^[A-H]\s*[.、．)）]?\s*\S/.test(clean(c.innerText)))) continue;
if (found.has(m[1])) continue;
found.set(m[1], { letter: m[1], text: clean(m[2]), element: el });
}
}
// 兜底2：仍然没有，就按 radio/checkbox 顺序生成 A~H（判断题/无字母样式）
if (!found.size) {
const inputs = Array.from(card.querySelectorAll('input[type=radio],input[type=checkbox]'));
inputs.forEach((input, i) => {
const letter = String.fromCharCode(65 + i);
const host = input.closest('label') || input.parentElement;
const t = clean(host && host.innerText).replace(/^[A-H]\s*[.、．)）]?\s*/, '');
found.set(letter, { letter, text: t || letter, element: host || input });
});
}
// 兜底3：判断题样式 —— 选项文字就是「对/错/正确/错误/是/否/√/×」这类单字，既无字母也无 input
if (!found.size) {
const TF = /^(对|错|正确|错误|是|否|√|×|✓|✗|T|F)$/;
const pool = Array.from(card.querySelectorAll('*')).filter((el) => {
const t = clean(el.innerText);
if (!TF.test(t)) return false;
return !Array.from(el.children).some((c) => TF.test(clean(c.innerText)));
});
pool.slice(0, 8).forEach((el, i) => {
const letter = String.fromCharCode(65 + i);
found.set(letter, { letter, text: clean(el.innerText), element: el });
});
}
return Array.from(found.values()).sort((a, b) => a.letter.localeCompare(b.letter));
}

function extractQuestions() {
const questions = [];
for (const doc of courseDocuments()) {
const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
const seenCards = new Set();
let node;
while ((node = walker.nextNode())) {
const kind = clean(node.textContent).match(kindPattern)?.[1];
if (!kind || !visible(node.parentElement)) continue;
let card = node.parentElement;
let options = [];
for (let depth = 0; card && depth < 9; depth++, card = card.parentElement) {
const cardText = clean(card.innerText);
const kinds = cardText.match(new RegExp(kindPattern.source, 'g')) || [];
if (kinds.length > 1) break;
options = optionElements(card);
if (options.length >= 2 && options.length <= 8) break;
}
if (!card || options.length < 2 || options.length > 8 || seenCards.has(card)) continue;
seenCards.add(card);
const full = card.innerText || '';
const firstOption = full.search(/(?:^|\n)\s*A\s*(?:[.、．]|\S)/);
const title = clean(firstOption >= 0 ? full.slice(0, firstOption) :
(node.parentElement.innerText || full))
.replace(/^\d+\s*/, '').replace(kindPattern, '').trim();
if (!title || title.length > 500 || options.some((option) => !option.text || option.text.length > 500)) continue;
questions.push({ kind, title, options, card, doc });
}
}
return questions;
}

function findButton(doc, label) {
const candidates = Array.from(doc.querySelectorAll('button,a,input[type="button"],input[type="submit"],[role="button"],div,span'))
.filter((el) => visible(el) && clean(el.value || el.innerText) === label);
return candidates.find((el) => /^(BUTTON|A|INPUT)$/.test(el.tagName)) ||
candidates.find((el) => !Array.from(el.children).some((child) => clean(child.innerText) === label)) || null;
}

function findNextButton() {
for (const doc of courseDocuments()) {
const known = doc.querySelector('#prevNextFocusNext, #right1, .nextChapter');
if (visible(known) && clean(known.innerText || known.title).includes('下一节')) return known;
const generic = findButton(doc, '下一节');
if (generic) return generic;
}
return null;
}

async function revealQuizQuestions() {
const docs = courseDocuments();
const submit = docs.map((doc) => findButton(doc, '提交')).find(Boolean);
if (!submit) return;
let scroller = submit.parentElement;
while (scroller && scroller !== submit.ownerDocument.body) {
const style = scroller.ownerDocument.defaultView.getComputedStyle(scroller);
if (/(auto|scroll)/.test(style.overflowY) && scroller.scrollHeight > scroller.clientHeight + 100) break;
scroller = scroller.parentElement;
}
if (!scroller || scroller === submit.ownerDocument.body) {
scroller = submit.ownerDocument.scrollingElement;
}
if (!scroller || scroller.scrollHeight <= scroller.clientHeight + 100) return;
scroller.scrollTop = 0;
await sleep(150);
for (let step = 0; step < 50; step++) {
const bottom = scroller.scrollHeight - scroller.clientHeight;
if (scroller.scrollTop >= bottom - 2) break;
scroller.scrollTop = Math.min(bottom, scroller.scrollTop + Math.max(300, scroller.clientHeight * 0.75));
await sleep(120);
}
}

async function waitForQuizQuestions() {
let submitDoc = null;
for (let attempt = 0; attempt < 240; attempt++) {
if (stopped) throw new Error('脚本已停止');
if (quizCompleted()) return null;
submitDoc = courseDocuments().find((doc) => findButton(doc, '提交'));
if (submitDoc) break;
if (attempt > 0 && attempt % 30 === 0) console.log(`测验提交按钮仍在加载，已等待 ${attempt / 2} 秒`);
await sleep(500);
}
if (!submitDoc) throw new Error('进入章节测验后等待 120 秒，仍未找到“提交”按钮。请检查题目框架是否正常加载');

await revealQuizQuestions();
let previousSignature = '';
let stableCount = 0;
for (let attempt = 0; attempt < 240; attempt++) {
if (stopped) throw new Error('脚本已停止');
if (quizCompleted()) return null;
const questions = extractQuestions();
const countText = clean(submitDoc.body.innerText).match(/题量\s*[:：]\s*(\d+)/);
const expected = countText ? Number(countText[1]) : null;
if (questions.length && (!expected || questions.length === expected)) {
const signature = questions.map((q) => `${q.kind}:${q.title}:${q.options.length}`).join('|');
stableCount = signature === previousSignature ? stableCount + 1 : 0;
previousSignature = signature;
if (stableCount >= 3) return questions;
} else {
stableCount = 0;
previousSignature = '';
}
if (attempt > 0 && attempt % 30 === 0) console.log(`测验题目仍在加载，已等待 ${attempt / 2} 秒；当前识别 ${questions.length} 道`);
await sleep(500);
}
throw new Error('测验框架已打开，但等待 120 秒仍未识别完整题目。可运行 app.inspectQuiz() 查看当前识别结果');
}

async function askDeepSeek(questions) {
const payload = questions.map((q, i) => ({
id: i + 1,
type: q.kind,
question: q.title,
options: q.options.map((o) => ({ letter: o.letter, text: o.text })),
}));
console.log('以下是本次发送给 DeepSeek 的题干和选项：', payload);
let response;
try {
response = await fetch(`${BRIDGE_URL}/answer`, {
method: 'POST',
headers: { 'Content-Type': 'application/json' },
body: JSON.stringify({ questions: payload }),
signal: AbortSignal.timeout(900000),
});
} catch (error) {
throw new Error(`无法连接本地 DeepSeek 服务。请确认启动窗口仍在运行，且 Edge 允许本地网络访问。详情：${error.message}`);
}
const data = await response.json().catch(() => null);
if (!response.ok) throw new Error(data?.error || `本地 DeepSeek 服务返回 HTTP ${response.status}`);
return data.answers;
}

function validateAnswers(questions, answers) {
if (!Array.isArray(answers) || answers.length !== questions.length) throw new Error('AI 返回的题目数量不匹配');
const result = new Map();
for (const item of answers) {
if (!Number.isInteger(item.id) || result.has(item.id) || !Array.isArray(item.letters))
throw new Error('AI 答案格式错误');
const q = questions[item.id - 1];
if (!q) throw new Error('AI 返回未知题号');
const letters = item.letters.map((letter) => clean(letter).toUpperCase());
if (!letters.length) throw new Error(`第 ${item.id} 题 AI 未给出选项，已停止提交`);
if (new Set(letters).size !== letters.length) throw new Error(`第 ${item.id} 题答案包含重复选项，已停止提交`);
if (q.kind !== '多选题' && letters.length !== 1)
throw new Error(`第 ${item.id} 题是${q.kind}，但 AI 返回了 ${letters.length} 个选项，已停止提交`);
const invalidLetters = letters.filter((letter) => !q.options.some((option) => option.letter === letter));
if (invalidLetters.length)
throw new Error(`第 ${item.id} 题 AI 返回了页面中不存在的选项：${invalidLetters.join('、')}，已停止提交`);
result.set(item.id, letters);
}
return result;
}

async function selectAnswers(questions, answers) {
for (let i = 0; i < questions.length; i++) {
const q = questions[i];
for (const letter of answers.get(i + 1)) {
if (stopped) throw new Error('脚本已停止');
const option = q.options.find((item) => item.letter === letter);
if (!option?.element?.isConnected) throw new Error(`第 ${i + 1} 题选项已变化`);
option.element.scrollIntoView({ block: 'center' });
const before = q.card.outerHTML;
option.element.click();
await sleep(150);
const after = q.card.outerHTML;
const input = option.element.matches('input') ? option.element : option.element.querySelector('input');
const checked = input?.checked || option.element.getAttribute('aria-checked') === 'true';
if (before === after && !checked) throw new Error(`第 ${i + 1} 题 ${letter} 选项未确认选中，已停止提交`);
}
}
}

async function confirmSubmitDialog() {
for (let i = 0; i < 20; i++) {
if (stopped) throw new Error('脚本已停止');
const dialogs = courseDocuments().flatMap((doc) =>
Array.from(doc.querySelectorAll('#popok,[role="dialog"],[role="alertdialog"],.layui-layer-dialog,.el-message-box,.modal')));
const platformButton = dialogs.find((el) => el.id === 'popok' && visible(el));
if (platformButton) {
const message = clean(platformButton.ownerDocument.querySelector('#popcontent')?.innerText);
if (/未作答|请选择|请作答|答完/.test(message) && !/确定提交|确认提交/.test(message))
throw new Error(`平台拒绝提交：${message}`);
console.log(`确认平台提交窗口：${message || '提交'}`);
platformButton.click();
return;
}
const dialog = dialogs.find((el) => el.id !== 'popok' && visible(el) && /提交|交卷/.test(clean(el.innerText)));
if (dialog) {
const confirm = findButton(dialog, '确定') || findButton(dialog, '确认') || findButton(dialog, '提交');
if (!confirm) throw new Error('提交确认窗口未找到确认按钮');
confirm.click();
return;
}
await sleep(250);
}
}

async function submitQuiz(doc) {
if (stopped) throw new Error('脚本已停止');
const submit = findButton(doc, '提交');
if (!submit) throw new Error('未找到测验提交按钮');
submit.scrollIntoView({ block: 'center' });
console.log('选项已选择，点击章节测验的提交按钮');
submit.click();
await confirmSubmitDialog();
console.log('提交已确认，等待学习通生成成绩或任务完成标记；确认后再点击“下一节”');
let elapsedHalfSeconds = 0;
while (!stopped) {
await sleep(500);
elapsedHalfSeconds++;
if (quizCompleted()) return;
if (elapsedHalfSeconds % 30 === 0) console.log(`成绩页仍在加载，已等待 ${elapsedHalfSeconds / 2} 秒`);
}
throw new Error('脚本已停止');
}

async function goToNextStep() {
if (stopped) throw new Error('脚本已停止');
const next = findNextButton();
if (!next) throw new Error('未找到页面下方的“下一节”按钮');
app._nextUnitPending = true;
const previousStep = app._currentStepTitle();
const activeTitle = (el) => {
try {
const n = el && el.querySelector('.posCatalog_name');
return n ? (n.getAttribute('title') || n.textContent || '').trim() : (el ? String(el.textContent || '').trim() : '');
} catch (_) { return ''; }
};
const activeBefore = document.querySelector('#coursetree .posCatalog_active');
const titleBefore = activeTitle(activeBefore);
app._clearCheckInterval();
app._videoEl = null;
app._locallyDone = new Set();
app._emptyVideoSince = 0;
app._tryTimes = 0;
app._docScrollAttempts = 0;
app._isPlaying = false;
next.scrollIntoView({ block: 'center' });
console.log(`${previousStep || '当前学习步骤'}完成，点击页面“下一节”，等待新内容加载`);
next.click();
let currentStep = '';
let stepReady = false;
for (let attempt = 0; attempt < 240; attempt++) {
if (stopped) throw new Error('脚本已停止');
await sleep(500);
currentStep = app._currentStepTitle();
const activeNow = document.querySelector('#coursetree .posCatalog_active');
const titleNow = activeTitle(activeNow);
// 两个相邻节点可能都是"视频"步骤：这时 _currentStepTitle 不会变，必须靠目录节点变化判断是否已切过去
const progressed = currentStep !== previousStep ||
activeNow !== activeBefore ||
(titleNow && titleBefore && titleNow !== titleBefore);
if (progressed && currentStep === '章节测验') {
stepReady = true;
break;
}
if (progressed && currentStep === '视频') {
app._videoEl = null;
if (app._getVideoEl()) {
stepReady = true;
break;
}
// 新小节标注为视频但没有 video 元素：记下起始时间，最多等 12 秒，交给 play() 判定是否空视频
if (!app._emptyVideoSince) app._emptyVideoSince = Date.now();
if (Date.now() - app._emptyVideoSince >= 12000) {
console.warn('%c新小节标注为视频，但 12 秒内没有加载出 video 元素，按空视频小节处理', 'color:#FF9800');
stepReady = true;
break;
}
}
if (attempt > 0 && attempt % 30 === 0) console.log(`下一学习步骤仍在加载，已等待 ${attempt / 2} 秒；当前页签：${currentStep || '未显示'}`);
}
if (!stepReady) {
throw new Error(`点击“下一节”后等待 120 秒，新学习步骤仍未加载完成；当前页签：${currentStep || '未显示'}`);
}
app._nextUnitPending = false;
app._videoEl = null;
app._initCellData();
app.play();
}

app.nextUnit = function () {
if (stopped || this._nextUnitPending) return;
// 下一跳之前有已完成的小节（或后面全已完成）→ 用目录扫描一次跳过；
// 否则沿用页面“下一节”按钮（测验页等场景必须走按钮）。
try {
const plan = this._findNextPendingCell();
if (plan && !plan.target) {
console.log("%c后面没有未完成的小节了，本课程学习完成了", "color:#4CAF50;font-weight:bold");
return;
}
if (plan && plan.target && plan.skipped.length > 0) {
this._nextUnitByTree();
return;
}
} catch (_) {}
this._nextUnitPending = true;
goToNextStep().catch((error) => {
this._nextUnitPending = false;
console.error('切换下一学习步骤失败:', error);
// 页面“下一节”按钮切换失败 → 退回目录扫描跳转（最多连续 3 次，防止死循环）
try {
const plan = this._findNextPendingCell();
if (plan && plan.target && (this._btnFailFallback = (this._btnFailFallback || 0) + 1) <= 3) {
console.warn('%c页面“下一节”按钮切换失败，改用目录扫描跳转', 'color:#FF9800;font-weight:bold');
setTimeout(() => {
try { this._nextUnitByTree(); } catch (e) { console.error('目录跳转也失败:', e); }
}, 1000);
}
} catch (_) {}
});
};

app.inspectQuiz = function () {
return extractQuestions().map((q, i) => ({
id: i + 1, type: q.kind, question: q.title,
options: q.options.map((o) => `${o.letter}. ${o.text}`),
}));
};

// 查看本节所有视频任务点的完成状态（多视频小节排查用）
app.inspectVideos = function () {
try {
const tasks = app._collectVideoTasks();
console.table(tasks.map((t, i) => ({
序号: i + 1,
平台已完成: t.finished,
本次已播完: app._isLocallyDone(t.video),
时长: isFinite(t.video.duration) ? Math.round(t.video.duration) : null,
进度: +Number(t.video.currentTime || 0).toFixed(1),
当前选中: t.video === app._videoEl,
})));
console.log(`本节共识别 ${tasks.length} 个视频任务点，未完成 ${tasks.filter((t) => !t.finished && !app._isLocallyDone(t.video)).length} 个`);
return tasks.length;
} catch (e) {
console.error('inspectVideos 失败:', e);
return 0;
}
};

// 查看整棵目录树每个小节的完成状态（验证"跳过已完成小节"判据）
app.inspectCompletedCells = function () {
try {
const el = app._getTreeContainer();
const chapters = el.children('ul').children('li');
const rows = [];
chapters.each((ci, li) => {
const nCells = $(li).find('.posCatalog_select:not(.firstLayer)');
nCells.each((ni, cell) => {
const $c = $(cell);
rows.push({
章: ci + 1,
节: ni + 1,
标题: ($c.find('.posCatalog_name').attr('title') || $c.find('.posCatalog_name').text() || '').slice(0, 22),
已完成: app._isCellCompleted(cell),
任务点数: app._cellTaskCount(cell),
完成图标: $c.find('.icon_Completed').length,
当前激活: $c.hasClass('posCatalog_active'),
});
});
});
console.table(rows);
const done = rows.filter((r) => r.已完成).length;
const empty = rows.filter((r) => !r.已完成 && r.任务点数 === 0).length;
console.log(`目录共 ${rows.length} 节，判定已完成 ${done} 节，任务点为 0 可跳过 ${empty} 节，未完成 ${rows.length - done - empty} 节`);
return rows.length;
} catch (e) {
console.error('inspectCompletedCells 失败:', e);
return 0;
}
};

// 预览"下一跳"：会跳过哪些已完成小节、最终落到哪一节（不点任何东西）
app.inspectNextCell = function () {
try {
const plan = app._findNextPendingCell();
if (plan.target) {
console.log(`%c下一跳 → 第${plan.target.ci + 1}章 第${plan.target.ni + 1}节`, 'color:#2196F3;font-weight:bold');
} else {
console.log('%c后面没有未完成的小节了', 'color:#FF9800;font-weight:bold');
}
if (plan.skipped.length) {
console.table(plan.skipped.map((s) => ({ 章: s.ci + 1, 节: s.ni + 1, 标题: ($(s.cell).find('.posCatalog_name').attr('title') || '').slice(0, 24), 任务点数: app._cellTaskCount(s.cell), 已完成: app._isCellCompleted(s.cell), 将会跳过: true })));
} else {
console.log('本次不跳过任何已完成小节');
}
return plan;
} catch (e) {
console.error('inspectNextCell 失败:', e);
return null;
}
};

// 查看当前页面的可滚动容器（图文/文档任务点排查用）
app.inspectScroll = function () {
try {
const cands = app._findScrollableContainers();
if (!cands.length) {
console.log('%c没有发现可滚动容器', 'color:#FF9800');
return 0;
}
console.table(cands.map((c, i) => ({
序号: i + 1,
depth: c.depth,
tag: c.el.tagName,
cls: String(c.el.className || '').slice(0, 28),
可滚动: c.range,
可见高: c.el.clientHeight,
图片数: c.images,
已到底: c.el.scrollTop + c.el.clientHeight >= c.el.scrollHeight - 5,
})));
return cands.length;
} catch (e) {
console.error('inspectScroll 失败:', e);
return 0;
}
};

// 全量诊断：期望题量 vs 已识别，并列出所有"像题目但没被采纳"的容器
app.inspectQuizFull = function () {
const docs = courseDocuments();
const submitDoc = docs.find((d) => findButton(d, '提交'));
const countText = submitDoc ? clean(submitDoc.body.innerText).match(/题量\s*[:：]\s*(\d+)/) : null;
const expected = countText ? Number(countText[1]) : null;
const questions = extractQuestions();
console.log('%c===== 测验诊断 =====', 'color:#2196F3;font-weight:bold');
console.log('页面题量:', expected === null ? '(页面没写“题量：”字样)' : expected);
console.log('脚本已识别:', questions.length, questions.length === expected ? '✅ 一致' : '❌ 不一致');
if (questions.length) {
console.table(questions.map((q, i) => ({ 序号: i + 1, 题型: q.kind, 题干: q.title.slice(0, 40), 选项数: q.options.length })));
}
const KIND_ALL = /(单选题|多选题|判断题|填空题|简答题|论述题|名词解释)/g;
const rows = [];
for (const d of docs) {
d.querySelectorAll('div, li, dl, table, section').forEach((el) => {
const t = clean(el.innerText);
if (!t || t.length > 2000) return;
const marks = t.match(KIND_ALL);
if (!marks) return;
rows.push({
tag: el.tagName,
cls: String(el.className || '').slice(0, 28),
id: el.id || '',
字数: t.length,
题型标记: marks.join('/'),
前40字: t.slice(0, 40),
});
});
}
console.table(rows.slice(-20));
if (!rows.length) console.warn('⚠ 整页没有题型字样，题目可能在跨域 iframe 或未渲染');

// 逐题卡探测：直接看 optionElements 在每个题卡里抓到了什么
const cards2 = [];
for (const d of docs) {
d.querySelectorAll('[id^="question"], .singleQuesId, .TiMu').forEach((el) => cards2.push(el));
}
console.log('%c--- 逐题卡选项探测 ---', 'color:#9C27B0;font-weight:bold');
cards2.forEach((el) => {
let opts = [];
try { opts = optionElements(el); } catch (e) { opts = []; }
const kind = (clean(el.innerText).match(/(单选题|多选题|判断题)/) || ['?'])[0];
const inputs = el.querySelectorAll('input').length;
const markers = Array.from(el.querySelectorAll('span,div,label,li,p,b,i,strong,a'))
.filter((x) => /^[A-H]$/.test(clean(x.textContent))).length;
console.log(
`[${el.id || el.className || el.tagName}] 题型=${kind} 选项数=${opts.length} 字母节点=${markers} input=${inputs}` +
(opts.length ? ' → ' + opts.map((o) => `${o.letter}:${o.text.slice(0, 8)}`).join(' ') : '')
);
});
return { expected, recognized: questions.length, rows: rows.length, cards: cards2.length };
};

app._advanceChapterTest = function () {
if (stopped || quizBusy) return;
quizBusy = true;
(async () => {
if (quizCompleted()) {
console.log('检测到当前章节测验已完成，点击“下一节”进入新视频');
await goToNextStep();
return;
}
console.log('已进入章节测验，等待题目和提交按钮加载');
const questions = await waitForQuizQuestions();
if (questions === null) {
console.log('检测到当前章节测验已完成，点击“下一节”进入新视频');
await goToNextStep();
return;
}
if (questions.length > 30) throw new Error('题目数量超过 30，已停止自动提交');
const docs = new Set(questions.map((q) => q.doc));
if (docs.size !== 1) throw new Error('题目跨多个框架，已停止自动提交');
const countText = clean(questions[0].doc.body.innerText).match(/题量\s*[:：]\s*(\d+)/);
if (countText && Number(countText[1]) !== questions.length)
throw new Error(`页面显示 ${countText[1]} 道题，脚本只识别 ${questions.length} 道，已停止提交`);
const signature = questions.map((q) => `${q.kind}:${q.title}`).join('|');
if (attemptedQuizzes.has(signature)) throw new Error('本次测验已尝试过，已停止重复提交');
console.log(`识别到 ${questions.length} 道题，正在调用 DeepSeek`);
const answers = validateAnswers(questions, await askDeepSeek(questions));
console.table(questions.map((q, i) => ({ 题号: i + 1, 题型: q.kind, 选择: answers.get(i + 1).join('') })));
await selectAnswers(questions, answers);
attemptedQuizzes.add(signature);
await submitQuiz(questions[0].doc);
console.log('章节测验提交已确认，点击“下一节”进入新视频');
await goToNextStep();
})().catch((error) => {
app._nextUnitPending = false;
console.error('章节测验自动作答停止:', error);
})
.finally(() => { quizBusy = false; });
};

}
function initializePlayer() {
const app = {
configs: {
autoplay: true,
retryInterval: 2000,
maxRetries: 10,
videoCheckInterval: 1000,
guardNoProgressMs: 7000,
guardResumeCooldownMs: 1500,
emptyVideoWaitMs: 15000,
autoAdvanceNoVideo: false,
},
_videoEl: null,
_treeContainerEl: null,
_isPlaying: false,
_currentRetryCount: 0,
_checkInterval: null,
_eventVideoEl: null,
_boundVideoHandlers: null,
_nextUnitPending: false,
_chapterAdvanceTimes: 0,
_cellData: {
cells: 0,
nCells: 0,
currentCellIndex: 0,
currentNCellIndex: 0,
currentVideoTitle: "",
},
get cellData() {
return this._cellData;
},
run() {
console.log("%c=== 学习通视频与章节测验助手 V4 启动 ===", "color:#4CAF50;font-size:16px;font-weight:bold");
this._nextUnitPending = false;
this._chapterAdvanceTimes = 0;
this._emptyVideoSince = 0;
this._locallyDone = new Set();
this._getTreeContainer();
this._initCellData();
console.log(`当前学习步骤：${this._currentStepTitle() || '等待页面加载'}`);
this._videoEl = null;
this._getVideoEl();
this._clearCheckInterval();
this._bindStepNavigation();
this.play();
},
_nextUnitByTree() {
if (this._nextUnitPending) {
console.warn('%c已有小节切换正在进行，忽略重复请求', 'color:#FF9800');
return;
}
this._nextUnitPending = true;
this._clearCheckInterval();
console.log("%c=== 准备切换到下一小节 ===", "color:#2196F3;font-size:14px");
try {
const plan = this._findNextPendingCell();
if (!plan.target) {
console.log("%c=====================================", "color:#4CAF50;font-size:16px");
console.log("%c==============本课程学习完成了==============", "color:#4CAF50;font-size:16px;font-weight:bold");
console.log("%c=====================================", "color:#4CAF50;font-size:16px");
this._nextUnitPending = false;
return;
}
const found = plan.target;
this._cellData.currentCellIndex = found.ci;
this._cellData.currentNCellIndex = found.ni;
if (plan.skipped.length) console.log(`%c跳过 ${plan.skipped.length} 个已完成的小节`, "color:#4CAF50;font-weight:bold");
console.log(`%c切换到: 第${found.ci + 1}章 第${found.ni + 1}节`, "color:#FF9800");
this.playCurrentIndex(found.cell);
} catch (error) {
this._nextUnitPending = false;
console.error('切换下一小节失败:', error);
}
},

// 从当前激活节点往后找下一个"未完成"小节（自动跳过已完成），不依赖 _cellData 下标
_findNextPendingCell() {
const el = this._getTreeContainer();
const chapters = el.children('ul').children('li');
const flat = [];
chapters.each((ci, li) => {
$(li).find('.posCatalog_select:not(.firstLayer)').each((ni, cell) => flat.push({ ci, ni, cell }));
});
let curIdx = flat.findIndex((x) => $(x.cell).hasClass('posCatalog_active'));
if (curIdx < 0) {
curIdx = flat.findIndex((x) => x.ci === this._cellData.currentCellIndex && x.ni === this._cellData.currentNCellIndex);
}
const skipped = [];
for (let i = curIdx + 1; i < flat.length; i++) {
if (this._shouldSkipCell(flat[i].cell)) { skipped.push(flat[i]); continue; }
return { target: flat[i], skipped, curFlatIndex: curIdx, total: flat.length };
}
return { target: null, skipped, curFlatIndex: curIdx, total: flat.length };
},

// 判断目录节点是否已完成（学习通目录用 .icon_Completed 标记，也兼容 title/aria-label 写法）
_isCellCompleted(cellEl) {
if (!cellEl) return false;
try {
const $c = $(cellEl);
if ($c.find('.icon_Completed, .icon_completed, .ans-job-finished-icon, [aria-label*="已完成"], [title*="已完成"]').length > 0) return true;
if (/icon_Completed/i.test(String(cellEl.className || ''))) return true;
} catch (_) {}
return false;
},

// 读取目录节点右侧的数字徽标（任务点数量）。0 表示这一节没有任务点，可以直接跳过
_cellTaskCount(cellEl) {
if (!cellEl) return null;
try {
const cands = Array.from(cellEl.querySelectorAll('span, em, i, b, div')).filter((el) => {
if (el.closest('.posCatalog_name')) return false;   // 标题里的数字不算
const t = (el.textContent || '').trim();
if (!/^\d{1,3}$/.test(t)) return false;
// 只取最内层数字节点
if (Array.from(el.children).some((c) => /^\d{1,3}$/.test((c.textContent || '').trim()))) return false;
if (el.getClientRects().length === 0) return false;
return true;
});
if (!cands.length) return null;
const pick = cands.find((c) => /icon|job|num|count|point/i.test(String(c.className || ''))) || cands[cands.length - 1];
return Number((pick.textContent || '').trim());
} catch (_) { return null; }
},

// 该小节是否可以直接跳过：已完成，或任务点数为 0（空小节/纯图文）
_shouldSkipCell(cellEl) {
if (!cellEl) return false;
if (this._isCellCompleted(cellEl)) return true;
return this._cellTaskCount(cellEl) === 0;
},
_clearCheckInterval() {
if (this._checkInterval) {
clearInterval(this._checkInterval);
this._checkInterval = null;
}
},
_startVideoMonitoring() {
this._clearCheckInterval();
this._guardLastTime = 0;
this._guardLastWallTs = 0;
this._guardLastResumeTs = 0;
this._mediaReloadTries = 0;
this._checkInterval = setInterval(() => {
this._checkVideoStatus();
}, this.configs.videoCheckInterval);
},
_tryResumePlayback(reason) {
const now = Date.now();
if (now - this._guardLastResumeTs < this.configs.guardResumeCooldownMs) {
return;
}
this._guardLastResumeTs = now;
const video = this._getVideoEl();
if (!video || !this._isPlaying) return;
video.muted = true;
video.defaultMuted = true;
video.volume = 0;
console.log(`%c触发视频保活恢复(${reason})`, "color:#607D8B");
video.play().catch((e) => {
console.warn("直接恢复播放失败，尝试静音恢复:", e);
video.muted = true;
video.play().catch((err) => {
console.error("静音恢复播放失败:", err);
});
});
},
_mediaReloadTries: 0,
_mediaBrokenAt: 0,
_handleBrokenMedia(video) {
const now = Date.now();
const code = video.error && video.error.code;
const reason = code === 4 ? '资源地址不支持/被拒绝(SRC_NOT_SUPPORTED)'
: code === 2 ? '网络错误(MEDIA_ERR_NETWORK)'
: code === 3 ? '解码失败(MEDIA_ERR_DECODE)'
: `无可用源(networkState=${video.networkState})`;
if (now - this._mediaBrokenAt > 15000) {
this._mediaBrokenAt = now;
console.error(`%c视频源加载不了：${reason}。已暂停保活重试以免无限刷屏。地址：${(video.currentSrc || video.src || '').slice(0, 120)}`, 'color:#F44336;font-weight:bold');
}
// 已完成的小节：平台不再下发媒体流，令牌也会过期 → 视频源必然坏。别硬修，直接跳下一节。
const completedMark = document.querySelector('.posCatalog_active .icon_Completed');
if (completedMark) {
this._clearCheckInterval();
console.warn('%c当前小节已标记“已完成”，平台不再下发媒体流（视频源必然失效），直接跳到下一节', 'color:#2196F3;font-weight:bold');
setTimeout(() => {
try {
this.nextUnit();
} catch (e) {
console.error('自动跳到下一节失败，请手动点“下一节”：', e);
}
}, 800);
return;
}
// 网络层断流（代理/限速掐断长连接）：不要立刻 load 重试，否则会加剧断流
if (code === 2) {
this._clearCheckInterval();
console.warn('%c视频流被网络中断（MEDIA_ERR_NETWORK）：通常是代理或限速掐断长连接。请给 *.cldisk.com 加直连规则后刷新重进本节。60 秒后自动重试一次。', 'color:#FF9800;font-weight:bold');
setTimeout(() => {
try {
if (this._videoEl) {
this._videoEl.referrerPolicy = 'unsafe-url';
this._videoEl.load();
}
this._mediaReloadTries = 0;
this.play();
} catch (_) {}
}, 60000);
return;
}
if (this._mediaReloadTries < 2) {
this._mediaReloadTries++;
setTimeout(() => {
try {
video.referrerPolicy = 'unsafe-url';
video.load();
video.play().catch(() => {});
} catch (_) {}
}, 2000 * this._mediaReloadTries);
return;
}
this._clearCheckInterval();
// 自动恢复：先重新进入本节拿新令牌，还不行就跳到下一节，避免整条流程停在这里
this._nodeRecoveryCount = (this._nodeRecoveryCount || 0) + 1;
console.warn(`%c本节视频多次重载仍失败（第 ${this._nodeRecoveryCount} 次），尝试重新进入本节以获取新的视频地址（referrerPolicy=${video.referrerPolicy}, document.referrer=${document.referrer || '(空)'}）`, 'color:#FF9800;font-weight:bold');
if (this._nodeRecoveryCount <= 2) {
const activeCell = document.querySelector('#coursetree .posCatalog_active');
setTimeout(() => {
try {
if (activeCell) this.playCurrentIndex(activeCell);
else this.play();
} catch (e) { console.error('重新进入本节失败:', e); }
}, 1500);
return;
}
this._nodeRecoveryCount = 0;
console.warn('%c连续重进本节仍失败，自动跳到下一节继续', 'color:#FF9800;font-weight:bold');
setTimeout(() => {
try { this.nextUnit(); } catch (e) { console.error('跳过失败小节失败:', e); }
}, 800);
},
_checkVideoStatus() {
try {
const video = this._getVideoEl();
if (!video) return;
if (video.error || (video.readyState === 0 && video.networkState === 3)) return this._handleBrokenMedia(video);
video.muted = true;
video.defaultMuted = true;
video.volume = 0;
if (video.paused && this._isPlaying) {
console.log("%c检测到视频暂停，尝试恢复播放...", "color:#FF5722");
// 播到片尾后再 play() 只会从头重播，必须先判"已完成"
const nearEnd = isFinite(video.duration) && video.duration > 0 && video.currentTime >= video.duration - 1.5;
if (nearEnd) {
console.log("%c视频已播放到结尾，检查本节是否还有未完成的视频", "color:#9C27B0;font-weight:bold");
this._isPlaying = false;
this._clearCheckInterval();
if (this._videoEl) this._markLocalDone(this._videoEl);
setTimeout(() => {
try { this._afterVideoEnded(); } catch (e) { console.error('切换失败:', e); }
}, 800);
return;
}
this._tryResumePlayback("paused");
} else if (this._isPlaying && !video.ended) {
const now = Date.now();
const current = Number(video.currentTime || 0);
if (this._guardLastWallTs === 0) {
this._guardLastWallTs = now;
this._guardLastTime = current;
} else {
const stalled = Math.abs(current - this._guardLastTime) < 0.01;
const stalledMs = now - this._guardLastWallTs;
if (stalled && stalledMs >= this.configs.guardNoProgressMs) {
this._tryResumePlayback("no-progress");
this._guardLastWallTs = now;
this._guardLastTime = Number(video.currentTime || 0);
} else if (!stalled) {
this._guardLastWallTs = now;
this._guardLastTime = current;
}
}
}
if (video.ended && this._isPlaying) {
console.log("%c检测到视频结束，准备切换下一个...", "color:#9C27B0");
this._isPlaying = false;
if (this._videoEl) this._markLocalDone(this._videoEl);
setTimeout(() => this._afterVideoEnded(), 1000);
}
} catch (e) {
console.error("视频状态检查失败:", e);
}
},
_tryTimes: 0,
_nodeRecoveryCount: 0,
_stepAdvanceTimes: 0,
_stepSwitchAt: 0,
_stepSwitchPending: false,
_delayedNextUnitTimer: null,
_guardLastTime: 0,
_guardLastWallTs: 0,
_guardLastResumeTs: 0,
async play() {
try {
if (this._isChapterTest()) {
this._videoEl = null;
this._isPlaying = false;
this._clearCheckInterval();
this._advanceChapterTest();
return;
}
if (this._currentStepTitle() !== '视频') this._emptyVideoSince = 0;
// 当前小节的目录节点已被标记完成 → 自动跳到下一个未完成的小节
try {
const activeCell = document.querySelector('#coursetree .posCatalog_active');
if (activeCell && this._shouldSkipCell(activeCell)) {
const tc = this._cellTaskCount(activeCell);
const why = this._isCellCompleted(activeCell) ? '已标记完成' : `任务点数为 ${tc}（空小节）`;
console.log(`%c当前小节${why}，自动跳到下一个未完成的小节`, 'color:#4CAF50;font-weight:bold');
this._isPlaying = false;
this._clearCheckInterval();
setTimeout(() => {
try { this.nextUnit(); } catch (e) { console.error('跳过已完成小节失败:', e); }
}, 600);
return;
}
} catch (_) {}
// 本节所有视频任务点都已完成（平台标记或本次刚播完）→ 进入下一小节
try {
const allTasks = this._collectVideoTasks();
if (allTasks.length && allTasks.every((t) => t.finished || this._isLocallyDone(t.video))) {
console.log('%c本节视频任务点已全部完成，切换下一小节', 'color:#4CAF50;font-weight:bold');
this._isPlaying = false;
this._clearCheckInterval();
setTimeout(() => {
try { this.nextUnit(); } catch (e) { console.error('切下一节失败:', e); }
}, 600);
return;
}
} catch (_) {}
const el = this._getVideoEl();
const noSource = !!el && !(el.currentSrc || el.src || (el.querySelector && el.querySelector('source[src]')));
if (el && !noSource) this._emptyVideoSince = 0;
if (el == null || noSource) {
if (this._currentStepTitle() === '视频') {
// 小节标注为"视频"但拿不到可用的 video / 视频源为空：等一会儿仍没有就判定为空视频小节，直接跳过
if (!this._emptyVideoSince) this._emptyVideoSince = Date.now();
const waitedMs = Date.now() - this._emptyVideoSince;
// 等 2 秒仍没有 video，且 iframe 里有可滚动的图文内容 → 直接按图文任务点滚动处理（不再等 15 秒）
if (waitedMs >= 2000) {
const docCand = this._findScrollableContainers().find((c) => c.depth > 0);
if (docCand) {
this._emptyVideoSince = 0;
console.warn('%c页面没有 video，但检测到 iframe 内可滚动的图文文档，按图文任务点处理', 'color:#2196F3;font-weight:bold');
await this._completeDocumentByScroll();
return;
}
}
const limitMs = this.configs.emptyVideoWaitMs || 15000;
if (waitedMs >= limitMs) {
this._emptyVideoSince = 0;
this._tryTimes = 0;
this._isPlaying = false;
this._clearCheckInterval();
// 等待超时：先看是不是图文/文档任务点（可滚动容器里有内容图片），是的话按图文流程完成
const scrollCands = this._findScrollableContainers();
if (scrollCands.length) {
console.warn('%c视频页等待超时，但检测到可滚动的图文/文档内容，改为图文任务点处理', 'color:#2196F3;font-weight:bold');
await this._completeDocumentByScroll();
return;
}
console.warn(`%c本节标注为“视频”，但等了 ${Math.round(waitedMs / 1000)} 秒仍没有可播放的视频（空视频小节），自动跳过`, 'color:#FF9800;font-weight:bold');
setTimeout(() => {
try { this.nextUnit(); } catch (e) { console.error('跳过空视频小节失败:', e); }
}, 800);
return;
}
throw new Error(noSource ? '视频元素没有可用源（空视频）' : '视频组件尚未加载完成');
}
if (this._advanceLearningStep()) {
console.log("%c当前不在视频页，已尝试切到下一学习步骤，2秒后重试", "color:#607D8B");
setTimeout(() => {
this.play();
}, 2000);
return;
}
if (this._isChapterTest()) {
this._advanceChapterTest();
return;
}
// 图文/文档任务点（无视频、非测验）：分多次滚动到底完成任务
if (await this._completeDocumentByScroll()) return;
this._isPlaying = false;
this._clearCheckInterval();
if (this.configs.autoAdvanceNoVideo) {
console.warn('%c当前小节未发现视频，按配置切换到下一小节', 'color:#FF9800');
this.nextUnit();
} else {
console.warn('%c当前小节未发现视频或可识别的学习步骤，已安全停止。确认无需完成课件后，可执行 app.nextUnit()。', 'color:#FF9800');
}
return;
}
// 视频已经在片尾（重新进入时常见）：按播放完成处理，避免从头重播或卡住
try {
if (el && isFinite(el.duration) && el.duration > 0 && el.currentTime >= el.duration - 1.5) {
console.log('%c当前视频已在片尾，直接按播放完成处理', 'color:#607D8B');
this._markLocalDone(el);
this._isPlaying = false;
this._clearCheckInterval();
setTimeout(() => { try { this._afterVideoEnded(); } catch (e) { console.error('片尾切换失败:', e); } }, 500);
return;
}
} catch (_) {}
this._isPlaying = true;
this._videoEventHandle();
try {
el.muted = true;
el.defaultMuted = true;
el.volume = 0;
el.playbackRate = 1;   // 明确锁定 1 倍速（原来只依赖页面默认值）
await el.play();
this._tryTimes = 0;
this._nodeRecoveryCount = 0;
this._btnFailFallback = 0;
console.log('%c视频开始播放，保持页面默认播放速度', 'color:#4CAF50');
this._startVideoMonitoring();
} catch (playError) {
console.error("视频播放失败:", playError);
this._handlePlayError(playError);
}
} catch (e) {
if (this._tryTimes >= this.configs.maxRetries) {
console.error("%c视频播放失败，已达到最大重试次数", "color:#F44336;font-weight:bold", e);
this._clearCheckInterval();
return;
}
this._tryTimes++;
console.log(`%c播放失败，${this.configs.retryInterval/1000}秒后重试 (${this._tryTimes}/${this.configs.maxRetries})`, "color:#FF9800");
setTimeout(() => {
this.play();
}, this.configs.retryInterval);
}
},
_advanceLearningStep() {
if (this._stepSwitchPending && Date.now() - this._stepSwitchAt < 4000) {
return true;
}
const currentStepTitle = this._currentStepTitle();

if (currentStepTitle === "章节测验" || currentStepTitle === "视频") {
return false;
}
const clickElement = (el, label) => {
if (!el) return false;
this._stepSwitchPending = true;
this._stepSwitchAt = Date.now();
console.log(`%c尝试点击${label}`, "color:#2196F3");
el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window }));
return true;
};
const videoTab = $(".prev_white:visible").filter((_, el) => {
const text = ($(el).text() || "").replace(/\s+/g, "");
return text === "2视频" || text === "视频";
}).get(0);
if (clickElement(videoTab, "“视频”页签")) {
return true;
}
return false;
},
_currentStepTitle() {
const cardsFrame = Array.from(document.querySelectorAll('iframe[src*="/knowledge/cards"]'))
.find((frame) => frame.getClientRects().length > 0);
if (cardsFrame) {
const num = new URL(cardsFrame.getAttribute('src'), location.href).searchParams.get('num');
if (num === '0') return '视频';
if (num === '1') return '章节测验';
}
const prevTitle = document.getElementsByClassName('prev_title')[0];
const text = prevTitle ? (prevTitle.title || prevTitle.textContent || '').trim() : '';
return text === '视频' || text === '章节测验' ? text : '';
},
_isChapterTest() {
return this._currentStepTitle() === '章节测验';
},
_advanceChapterTest() {
if (this._chapterAdvanceTimes >= 3) {
console.error('%c章节测验页面连续跳转失败，已停止以避免页面循环。请手动处理后执行 app.run()。', 'color:#F44336;font-weight:bold');
return;
}
const nextButton = $('#prevNextFocusNext:visible, #right1:visible, .nextChapter:visible').first().get(0);
if (!nextButton) {
console.warn('%c未找到章节测验的下一步按钮，已停止。', 'color:#FF9800');
return;
}
this._chapterAdvanceTimes++;
console.log('%c检测到章节测验，尝试进入下一学习步骤', 'color:#607D8B');
nextButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
setTimeout(() => this.play(), 2000);
},
_bindStepNavigation() {
if (this._stepNavigationBound) {
return;
}
this._stepNavigationBound = true;
const reenterVideoMode = () => {
this._videoEl = null;
this._isPlaying = false;
this._stepSwitchPending = true;
this._stepSwitchAt = Date.now();
setTimeout(() => {
try {
this._initCellData();
} catch (e) {}
this.play();
}, 1800);
};
$(document).off('click.xuexitongPlayerV4', '.prev_white').on('click.xuexitongPlayerV4', '.prev_white', (e) => {
const text = ($(e.currentTarget).text() || "").replace(/\s+/g, "");
if (text.includes("视频") || text.includes("章节测验")) {
console.log(`%c检测到步骤切换点击：${text}，准备重新识别页面`, "color:#607D8B");
reenterVideoMode();
}
});
},
_handlePlayError(error) {
console.error("播放错误详情:", error);
const video = this._getVideoEl();
if (video) {
video.muted = true;
video.play().then(() => {
console.log("%c静音播放成功", "color:#4CAF50");
this._tryTimes = 0;
this._startVideoMonitoring();
if (this._delayedNextUnitTimer) {
clearTimeout(this._delayedNextUnitTimer);
this._delayedNextUnitTimer = null;
}
}).catch(e => {
console.error("静音播放也失败:", e);
if (this._delayedNextUnitTimer) {
clearTimeout(this._delayedNextUnitTimer);
}
this._isPlaying = false;
if (this._tryTimes >= this.configs.maxRetries) {
console.error('%c静音播放失败，已达到最大重试次数', 'color:#F44336;font-weight:bold', e);
return;
}
this._tryTimes++;
this._delayedNextUnitTimer = setTimeout(() => {
this._delayedNextUnitTimer = null;
this.play();
}, this.configs.retryInterval);
});
}
},
playCurrentIndex(nCell) {
this._videoEl = null;   // 换节必须清缓存，否则会盯着上一节已移除的 video 元素
this._locallyDone = new Set();   // 换节后"本地已播完"标记作废
this._emptyVideoSince = 0;   // 换节后重置"空视频等待"计时
this._tryTimes = 0;
this._docScrollAttempts = 0;
if (!nCell) {
const el = this._getTreeContainer();
const cells = el.children("ul").children("li");
const nCells = $(cells.get(this._cellData.currentCellIndex)).find('.posCatalog_select:not(.firstLayer)');
nCell = nCells.get(this._cellData.currentNCellIndex);
}
const $nCell = $(nCell);
const clickableSpan = $nCell.find(".posCatalog_name")[0];
if (!clickableSpan) {
console.error("%c===========找不到可点击的课程节点，播放下一个视频失败==============", "color:#F44336");
this._nextUnitPending = false;
return;
}
console.log(`%c点击切换到: ${$(clickableSpan).attr('title') || '未知标题'}`, "color:#2196F3");
$(clickableSpan).click();
this._videoEl = null;
this._isPlaying = false;
console.log("%c等待视频加载...", "color:#FF9800");
setTimeout(() => {
this._initCellData();
// 页面切换稳定后才释放锁，避免 3 秒加载窗口内被重复的 nextUnit 再跳一次
this._nextUnitPending = false;
if (this.configs.autoplay) {
this.play();
}
}, 3000);
},
_initCellData() {
const el = this._getTreeContainer();
const cells = el.children("ul").children("li");
this._cellData.cells = cells.length;
let nCellCounts = 0;
let foundCurrent = false;
cells.each((i, v) => {
const nCells = $(v).find('.posCatalog_select:not(.firstLayer)');
nCellCounts += nCells.length;
nCells.each((j, e) => {
const _el = $(e);
if (_el.hasClass("posCatalog_active")) {
this._cellData.currentCellIndex = i;
this._cellData.currentNCellIndex = j;
foundCurrent = true;
const titleSpan = _el.find('.posCatalog_name')[0];
if (titleSpan) {
this._cellData.currentVideoTitle = $(titleSpan).attr('title');
}
}
});
});
this._cellData.nCells = nCellCounts;

if (!foundCurrent && nCellCounts > 0) {
console.warn("%c未找到当前激活的视频节点，可能需要手动选择", "color:#FF9800");
}
console.log(`%c课程信息: ${this._cellData.cells}章, ${this._cellData.nCells}节, 当前: 第${this._cellData.currentCellIndex + 1}章第${this._cellData.currentNCellIndex + 1}节`, "color:#607D8B");
},
_getTreeContainer() {
if (!this._treeContainerEl) {
const el = $('#coursetree');
if (el.length <= 0) {
throw new Error("找不到视频列表");
}
this._treeContainerEl = el;
}
return this._treeContainerEl;
},
_getVideoEl() {
// 换节后旧的 video 元素会被移出文档，但缓存还指着它（表现为 readyState=0 / networkState=3 且不报错）
if (this._videoEl && !this._videoEl.isConnected) this._videoEl = null;

// 本节可能有多个视频任务点（部分已完成）：缓存若已完成就丢弃，改选未完成的那个
try {
const tasks = this._collectVideoTasks();
if (tasks.length) {
if (this._videoEl) {
const cached = tasks.find((t) => t.video === this._videoEl);
if (cached && (cached.finished || this._isLocallyDone(cached.video))) this._videoEl = null;
}
if (!this._videoEl) {
const pending = tasks.find((t) => !t.finished && !this._isLocallyDone(t.video));
if (pending) {
this._videoEl = pending.video;
const doneCount = tasks.filter((t) => t.finished || this._isLocallyDone(t.video)).length;
console.log(`%c本节共 ${tasks.length} 个视频任务点，${doneCount} 个已完成，选择下一个未完成的播放`, 'color:#607D8B');
}
}
}
} catch (_) {}

if (!this._videoEl) {
try {
const findVideo = (frame, depth) => {
if (depth > 2) return null;
const frameDocument = frame.contentDocument || frame.contentWindow?.document;
if (!frameDocument) return null;
const $frameDocument = $(frameDocument);
const directVideo = $frameDocument.find('video#video_html5_api, video[id*="video_html5"]').get(0)
|| $frameDocument.find('video').get(0);
if (directVideo) return directVideo;
const nestedFrames = $frameDocument.find('iframe.ans-insertvideo-online, iframe[src*="video"]');
for (const nestedFrame of nestedFrames.toArray()) {
const nestedVideo = findVideo(nestedFrame, depth + 1);
if (nestedVideo) return nestedVideo;
}
return null;
};
for (const frame of $('iframe').toArray()) {
const video = findVideo(frame, 0);
if (video) {
this._videoEl = video;
break;
}
}
} catch (e) {
console.error("获取视频元素失败:", e);
return null;
}
}
if (!this._videoEl) return null;

const video = this._videoEl;
video.muted = true;
video.defaultMuted = true;
video.volume = 0;
// s2.cldisk.com 等 CDN 强校验 Referer：缺了就 403 → MEDIA_ERR_SRC_NOT_SUPPORTED。
// 页面/iframe 可能设了 no-referrer，这里强行改回完整 Referer 策略。
try {
if (video.referrerPolicy !== 'unsafe-url') {
const wasBroken = !!video.error || video.readyState === 0;
video.referrerPolicy = 'unsafe-url';
if (wasBroken) {
console.warn('%c已把 video 的 referrerPolicy 设为 unsafe-url 并重新加载（修复 CDN 403 防盗链）', 'color:#FF9800');
video.load();
video.play().catch(() => {});
}
}
} catch (_) {}
return video;
},

// 收集页面（含 iframe）里所有视频元素，并判断各自任务点是否已完成
_collectVideoTasks() {
const tasks = [];
const seen = new Set();
const visitDoc = (doc, depth) => {
if (!doc || depth > 2) return;
let videos = [];
try {
videos = Array.from(doc.querySelectorAll('video#video_html5_api, video[id*="video_html5"]'));
if (!videos.length) videos = Array.from(doc.querySelectorAll('video'));
} catch (_) {}
videos.forEach((v) => {
if (seen.has(v)) return;
seen.add(v);
tasks.push({ video: v, finished: this._isVideoFinished(v) });
});
let frames = [];
try { frames = Array.from(doc.querySelectorAll('iframe')); } catch (_) {}
frames.forEach((f) => {
let sub = null;
try { sub = f.contentDocument || (f.contentWindow && f.contentWindow.document); } catch (_) {}
if (sub) visitDoc(sub, depth + 1);
});
};
visitDoc(document, 0);
return tasks;
},

// 判断某个 video 所在的任务点是否已被平台标记为完成
_isVideoFinished(video) {
try {
let el = video;
let hops = 0;
while (el && hops++ < 20) {
const cls = String(el.className || '');
if (/ans-job-finished|job-finished/i.test(cls)) return true;
if (el.getAttribute && /已完成/.test(el.getAttribute('aria-label') || '')) return true;
el = el.parentElement;
}
// 宿主 iframe 的外层卡片（任务点标记在主页面的容器上）
let win = video.ownerDocument && video.ownerDocument.defaultView;
let frameEl = win && win.frameElement;
let hop = 0;
while (frameEl && hop++ < 6) {
const fcls = String(frameEl.className || '');
if (/ans-job-finished|job-finished/i.test(fcls)) return true;
const card = frameEl.closest && frameEl.closest('.ans-attach-ct, [class*="ans-attach"], [class*="ans-job"]');
if (card) {
const ccls = String(card.className || '');
if (/ans-job-finished|job-finished/i.test(ccls)) return true;
if (card.querySelector && card.querySelector('.icon_Completed, .ans-job-finished-icon, [aria-label*="已完成"]')) return true;
}
const owner = frameEl.ownerDocument;
if (!owner || owner === document) break;
const w = owner.defaultView;
frameEl = w && w.frameElement;
}
} catch (_) {}
return false;
},

_markLocalDone(video) {
if (!this._locallyDone) this._locallyDone = new Set();
this._locallyDone.add(video);
},
_isLocallyDone(video) {
return !!(this._locallyDone && this._locallyDone.has(video));
},

// 收集可滚动容器（主文档 + iframe），用于图文/文档任务点自动滚动
_findScrollableContainers() {
const out = [];
const seen = new Set();
const scan = (doc, depth) => {
if (!doc || depth > 3) return;
try {
const els = doc.querySelectorAll('*');
for (const el of els) {
try {
if (seen.has(el)) continue;
if (el.closest && el.closest('#coursetree, .posCatalog, .prev_ul, .prev_list')) continue;
if (!el.getClientRects().length) continue;
const range = el.scrollHeight - el.clientHeight;
if (range < 120) continue;
const cs = doc.defaultView.getComputedStyle(el);
const oy = cs.overflowY;
if (!(oy === 'auto' || oy === 'scroll' || oy === 'overlay')) continue;
if (el.clientHeight < 150 || el.clientWidth < 250) continue;
seen.add(el);
out.push({ doc, el, range, images: el.querySelectorAll('img').length, depth });
} catch (_) {}
}
const se = doc.scrollingElement || doc.documentElement;
if (se && !seen.has(se) && depth > 0) {
const range = se.scrollHeight - se.clientHeight;
if (range >= 120) {
seen.add(se);
out.push({ doc, el: se, range, images: doc.querySelectorAll('img').length, depth });
}
}
} catch (_) {}
try {
doc.querySelectorAll('iframe').forEach((f) => {
try { scan(f.contentDocument, depth + 1); } catch (_) {}
});
} catch (_) {}
};
scan(document, 0);
out.sort((a, b) => (b.depth > 0 ? 1 : 0) - (a.depth > 0 ? 1 : 0) || (b.images > 0 ? 1 : 0) - (a.images > 0 ? 1 : 0) || b.range - a.range);
return out;
},

// 图文/文档任务点：分多次把滚动条拖到底，触发平台的“已读/完成”事件
async _completeDocumentByScroll() {
if (this._docScrollInProgress) return true;
const cands = this._findScrollableContainers();
if (!cands.length) return false;
const best = cands[0];
const el = best.el;
const total = Math.max(0, el.scrollHeight - el.clientHeight);
this._docScrollInProgress = true;
this._docScrollAttempts = (this._docScrollAttempts || 0) + 1;
console.log(`%c检测到图文/文档任务点（可滚动 ${total}px，图片 ${best.images} 张），开始分 8 次滚动到底（第 ${this._docScrollAttempts} 次）`, 'color:#2196F3;font-weight:bold');
try {
const steps = 8;
for (let i = 1; i <= steps; i++) {
el.scrollTop = Math.round((total * i) / steps);
el.dispatchEvent(new Event('scroll', { bubbles: true }));
await new Promise((r) => setTimeout(r, 650));
}
// 有些文档是“图片懒加载 + 到底部才算读完”，再等平台响应
await new Promise((r) => setTimeout(r, 2500));
} finally {
this._docScrollInProgress = false;
}
const activeCell = document.querySelector('#coursetree .posCatalog_active');
if (activeCell && this._shouldSkipCell(activeCell)) {
console.log('%c图文任务点已完成，切换到下一节', 'color:#4CAF50;font-weight:bold');
this._docScrollAttempts = 0;
this._clearCheckInterval();
setTimeout(() => { try { this.nextUnit(); } catch (e) { console.error('切换下一节失败:', e); } }, 500);
return true;
}
if (this._advanceLearningStep()) {
console.log('%c图文任务点滚动完成，切换到下一个学习步骤', 'color:#607D8B');
return true;
}
if (this._docScrollAttempts < 2) {
console.warn(`%c已滚动到底（第 ${this._docScrollAttempts} 次），平台尚未标记完成，3 秒后再检查一次`, 'color:#FF9800');
setTimeout(() => { try { this.play(); } catch (_) {} }, 3000);
} else {
this._docScrollAttempts = 0;
console.warn('%c连续滚动 2 次仍未标记完成，停止重试，请手动确认这一节', 'color:#FF9800;font-weight:bold');
}
return true;
},
_videoEventHandle() {
const el = this._videoEl;
if (!el) {
console.log("videoEl未加载");
return;
}
if (this._eventVideoEl === el) return;
this._detachVideoEvents();
this._eventVideoEl = el;
this._boundVideoHandlers = {
ended: this._handleVideoEnded.bind(this),
loadedmetadata: this._handleVideoLoaded.bind(this),
play: this._handleVideoPlay.bind(this),
pause: this._handleVideoPause.bind(this),
};
el.addEventListener('ended', this._boundVideoHandlers.ended);
el.addEventListener('loadedmetadata', this._boundVideoHandlers.loadedmetadata);
el.addEventListener('play', this._boundVideoHandlers.play);
el.addEventListener('pause', this._boundVideoHandlers.pause);
},
_detachVideoEvents() {
if (!this._eventVideoEl || !this._boundVideoHandlers) return;
this._eventVideoEl.removeEventListener('ended', this._boundVideoHandlers.ended);
this._eventVideoEl.removeEventListener('loadedmetadata', this._boundVideoHandlers.loadedmetadata);
this._eventVideoEl.removeEventListener('play', this._boundVideoHandlers.play);
this._eventVideoEl.removeEventListener('pause', this._boundVideoHandlers.pause);
this._eventVideoEl = null;
this._boundVideoHandlers = null;
},
_handleVideoEnded(e) {
const title = this._cellData.currentVideoTitle;
console.warn(`%c============'${title}' 播放完成=============`, "color:#4CAF50;font-weight:bold");
this._isPlaying = false;
this._clearCheckInterval();
const doneEl = (e && e.target) || this._videoEl;
if (doneEl) this._markLocalDone(doneEl);
setTimeout(() => this._afterVideoEnded(), 1000);
},
// 一个视频播完：本节还有未完成的视频任务点就继续播下一个，否则才切到下一小节
_afterVideoEnded() {
const tasks = this._collectVideoTasks();
const pending = tasks.filter((t) => !t.finished && !this._isLocallyDone(t.video));
if (pending.length) {
console.log(`%c本节还有 ${pending.length} 个未完成的视频任务点，继续播下一个`, 'color:#2196F3;font-weight:bold');
this._videoEl = pending[0].video;
this.play();
return;
}
this.nextUnit();
},
_handleVideoLoaded(e) {
console.log(`%c============视频加载完成=============`, "color:#2196F3");
if (this.configs.autoplay && !this._isPlaying) {
this.play();
}
},
_handleVideoPlay(e) {
const title = this._cellData.currentVideoTitle;
console.info(`%c============'${title}' 开始播放=============`, "color:#4CAF50");
this._isPlaying = true;
this._stepSwitchPending = false;
const video = this._getVideoEl();
this._guardLastTime = Number(video?.currentTime || 0);
this._guardLastWallTs = Date.now();
if (this._delayedNextUnitTimer) {
clearTimeout(this._delayedNextUnitTimer);
this._delayedNextUnitTimer = null;
}
},
_handleVideoPause(e) {
console.log(`%c============视频暂停=============`, "color:#FF9800");
},
_bindPageGuards() {
const preventPause = (e) => {
e.stopPropagation();
e.preventDefault();
};
const resumePlaybackNow = () => this._tryResumePlayback('page-event');
this._pageGuards = { preventPause, resumePlaybackNow };
document.addEventListener('mouseleave', preventPause);
window.addEventListener('mouseleave', preventPause);
document.addEventListener('mouseout', preventPause);
window.addEventListener('mouseout', preventPause);
window.addEventListener('blur', resumePlaybackNow);
document.addEventListener('visibilitychange', resumePlaybackNow);
},
destroy() {
this._isPlaying = false;
this._clearCheckInterval();
this._detachVideoEvents();
if (this._delayedNextUnitTimer) clearTimeout(this._delayedNextUnitTimer);
$(document).off('.xuexitongPlayerV4');
if (this._pageGuards) {
const { preventPause, resumePlaybackNow } = this._pageGuards;
document.removeEventListener('mouseleave', preventPause);
window.removeEventListener('mouseleave', preventPause);
document.removeEventListener('mouseout', preventPause);
window.removeEventListener('mouseout', preventPause);
window.removeEventListener('blur', resumePlaybackNow);
document.removeEventListener('visibilitychange', resumePlaybackNow);
this._pageGuards = null;
}
},
};
attachQuizAutomation(app);
PAGE.app = app;
PAGE[APP_KEY] = app;

try {
app.run();
app._bindPageGuards();
} catch (error) {
console.error("%c脚本运行失败: ", "color:#F44336;font-weight:bold", error.message);
console.log("请检查是否在正确的课程播放页面，或者页面结构是否再次发生改变。");
}
}
})();
