// 抓题器：在学习通测验页执行（通过本地服务注入）
// fetch('http://127.0.0.1:37842/quiz-dump.js').then(r=>r.text()).then(eval)
(function () {
  const CTX = '__xuexitongQuizBridge';
  const KIND = /(单选题|多选题|判断题|填空题|简答题)/;

  // 1. 收集主文档 + 所有同源 iframe 的 document（学习通题目常在 iframe 里）
  const docs = [];
  (function walk(doc, depth) {
    if (!doc || depth > 3 || docs.includes(doc)) return;
    docs.push(doc);
    doc.querySelectorAll('iframe').forEach((f) => {
      try { walk(f.contentDocument, depth + 1); } catch (_) { /* 跨域跳过 */ }
    });
  })(document, 0);

  const text = (el) => ((el && el.innerText) || '').replace(/\s+/g, ' ').trim();
  const visible = (el) => !!el && el.getClientRects().length > 0;

  // 2. 在题卡内找选项元素：优先带 A. B. 前缀的，其次 radio/checkbox 的父容器
  function optionElements(card) {
    let els = Array.from(card.querySelectorAll('li, label, .option, .optionLi, [class*="option"], [class*="answer"] li'))
      .filter((el) => visible(el) && text(el) && text(el).length <= 400);
    els = els.filter((el) => !els.some((o) => o !== el && o.contains(el)));

    const lettered = els.filter((el) => /^[A-H]\s*[.、．)）]/.test(text(el)));
    if (lettered.length >= 2) return lettered.slice(0, 8);

    const inputs = Array.from(card.querySelectorAll('input[type=radio], input[type=checkbox]'));
    if (inputs.length >= 2) {
      return inputs.slice(0, 8).map((input) => input.closest('label') || input.parentElement);
    }
    return els.slice(0, 8);
  }

  // 3. 用文本游标找「单选题」这类标记，再向上爬到包含选项的题卡
  const items = [];
  const seen = new Set();
  for (const doc of docs) {
    if (!doc.body) continue;
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const kind = (node.textContent || '').match(KIND);
      if (!kind || !visible(node.parentElement)) continue;

      let card = node.parentElement;
      let options = [];
      for (let depth = 0; card && depth < 9; depth++, card = card.parentElement) {
        const marks = (text(card).match(new RegExp(KIND.source, 'g')) || []);
        if (marks.length > 1) { card = null; break; }   // 爬到包含多道题的容器了，收手
        options = optionElements(card);
        if (options.length >= 2) break;
      }
      if (!card || options.length < 2 || seen.has(card)) continue;
      seen.add(card);

      const full = text(card);
      const firstOpt = full.search(/(?:^|\s)[A-H]\s*[.、．)）]/);
      const stem = (firstOpt > 0 ? full.slice(0, firstOpt) : text(node.parentElement))
        .replace(KIND, '').replace(/^\s*\d+\s*[.、．]?\s*/, '').trim();
      if (!stem || stem.length > 800) continue;

      items.push({
        no: items.length + 1,
        kind: kind[1],
        stem,
        options: options.map((el, i) => {
          const t = text(el);
          const m = t.match(/^([A-H])\s*[.、．)）]?\s*(.*)$/);
          return m ? { letter: m[1], text: m[2].trim().slice(0, 400) } : { letter: String.fromCharCode(65 + i), text: t.slice(0, 400) };
        }),
      });
    }
  }

  window[CTX] = { docs, items };

  if (!items.length) {
    console.error('%c❌ 没抓到题目。确认：1) 当前是测验作答页 2) 题目已经加载出来 3) 有可见的「单选题/多选题/判断题」字样',
      'color:#F44336;font-weight:bold');
    return;
  }

  console.log(`%c✅ 已识别 ${items.length} 道题，正在发送到本地服务…`, 'color:#4CAF50;font-weight:bold');
  console.table(items.map((q) => ({ 题号: q.no, 题型: q.kind, 题干: q.stem.slice(0, 40) + (q.stem.length > 40 ? '…' : ''), 选项数: q.options.length })));

  fetch('http://127.0.0.1:37842/quiz', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: location.href, title: document.title, time: new Date().toISOString(), items }),
  })
    .then((r) => r.json())
    .then((res) => console.log(`%c📨 已投递给本地服务（${res.saved} 道题）。等我把答案写好后，执行：\nfetch('http://127.0.0.1:37842/quiz-fill.js').then(r=>r.text()).then(eval)`, 'color:#2196F3;font-weight:bold'))
    .catch((e) => console.error('❌ 发送失败（本地服务没起？）：', e));
})();
