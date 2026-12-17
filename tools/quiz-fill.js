// 回填器：抓完题、拿到答案后在学习通测验页执行（通过本地服务注入）
// fetch('http://127.0.0.1:37842/quiz-fill.js').then(r=>r.text()).then(eval)
(function () {
  const CTX = '__xuexitongQuizBridge';
  const KIND = /(单选题|多选题|判断题|填空题|简答题)/;

  const text = (el) => ((el && el.innerText) || '').replace(/\s+/g, ' ').trim();
  const visible = (el) => !!el && el.getClientRects().length > 0;

  // 抓题器已经把 docs/items 挂在 window 上；没有就重新抓一遍
  function collect() {
    const docs = [];
    (function walk(doc, depth) {
      if (!doc || depth > 3 || docs.includes(doc)) return;
      docs.push(doc);
      doc.querySelectorAll('iframe').forEach((f) => {
        try { walk(f.contentDocument, depth + 1); } catch (_) {}
      });
    })(document, 0);

    function optionElements(card) {
      let els = Array.from(card.querySelectorAll('li, label, .option, .optionLi, [class*="option"], [class*="answer"] li'))
        .filter((el) => visible(el) && text(el) && text(el).length <= 400);
      els = els.filter((el) => !els.some((o) => o !== el && o.contains(el)));
      const lettered = els.filter((el) => /^[A-H]\s*[.、．)）]/.test(text(el)));
      if (lettered.length >= 2) return { els: lettered.slice(0, 8), via: 'letter' };
      const inputs = Array.from(card.querySelectorAll('input[type=radio], input[type=checkbox]'));
      if (inputs.length >= 2) {
        return { els: inputs.slice(0, 8).map((i) => i.closest('label') || i.parentElement), inputs: inputs.slice(0, 8), via: 'input' };
      }
      return { els: els.slice(0, 8), via: 'fallback' };
    }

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
        let pack = null;
        for (let depth = 0; card && depth < 9; depth++, card = card.parentElement) {
          const marks = (text(card).match(new RegExp(KIND.source, 'g')) || []);
          if (marks.length > 1) { card = null; break; }
          pack = optionElements(card);
          if (pack.els.length >= 2) break;
        }
        if (!card || !pack || pack.els.length < 2 || seen.has(card)) continue;
        seen.add(card);
        items.push({ card, ...pack });
      }
    }
    return items;
  }

  function letterOf(el, index) {
    const m = text(el).match(/^([A-H])\s*[.、．)）]?/);
    return m ? m[1] : String.fromCharCode(65 + index);
  }

  function clickOption(pack, index) {
    const el = pack.els[index];
    if (!el) return false;
    const input = pack.inputs ? pack.inputs[index] : el.querySelector && el.querySelector('input[type=radio], input[type=checkbox]');
    const target = input || el;
    ['mousedown', 'mouseup', 'click'].forEach((type) => {
      target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    });
    if (target.click && !input) target.click();
    return true;
  }

  function isChecked(pack, index) {
    const el = pack.els[index];
    const input = (pack.inputs && pack.inputs[index]) || (el && el.querySelector && el.querySelector('input[type=radio], input[type=checkbox]'));
    if (input) return !!input.checked;
    return /checked|active|selected|on/.test((el && el.className) || '');
  }

  fetch('http://127.0.0.1:37842/answers', { cache: 'no-store' })
    .then((r) => { if (!r.ok) throw new Error('还没有答案'); return r.json(); })
    .then((data) => {
      const answers = (data && data.answers) || [];
      if (!answers.length) throw new Error('answers.json 里没有 answers 数组');

      const items = collect();
      console.log(`%c页面识别 ${items.length} 题 / 答案 ${answers.length} 条`, 'color:#607D8B');
      if (items.length !== answers.length) {
        console.warn('%c⚠ 数量不一致，仍然按题号顺序对齐，请逐题核对后再提交', 'color:#FF9800');
      }

      const report = [];
      answers.forEach((ans, i) => {
        const pack = items[i];
        if (!pack) { report.push(`第${i + 1}题: 页面上没找到对应题卡`); return; }

        const letters = String(ans.answer || ans.letters || '').toUpperCase().replace(/[^A-H]/g, '').split('');
        if (!letters.length) { report.push(`第${i + 1}题: 答案为空`); return; }

        const done = [];
        letters.forEach((L) => {
          const idx = pack.els.findIndex((el, j) => letterOf(el, j) === L);
          if (idx < 0) { done.push(`${L}✗(页面无此选项)`); return; }
          if (isChecked(pack, idx)) { done.push(`${L}✓(已选中)`); return; }
          clickOption(pack, idx);
          setTimeout(() => {
            if (!isChecked(pack, idx)) console.warn(`第${i + 1}题 ${L} 点击后未确认选中，请手动勾选`);
          }, 200);
          done.push(`${L}✓`);
        });
        report.push(`第${i + 1}题[${ans.kind || '?'}]: ${done.join(' ')}${ans.note ? '  ← ' + ans.note : ''}`);
      });

      console.log('%c===== 回填结果 =====', 'color:#4CAF50;font-weight:bold;font-size:14px');
      report.forEach((line) => console.log(line));

      if (answers.some((a) => !String(a.answer || '').trim())) {
        console.warn('%c⚠ 存在空答案，别提交，先补答案再跑一次', 'color:#F44336;font-weight:bold');
        return;
      }

      if (data.autosubmit) {
        setTimeout(() => {
          const submit = Array.from(document.querySelectorAll('a,button,input,div,span'))
            .find((el) => visible(el) && /^\s*提交\s*$/.test(text(el)));
          if (submit) { submit.click(); console.log('%c已点击「提交」，注意确认真实弹窗', 'color:#2196F3'); }
          else console.warn('没找到「提交」按钮，请手动点击');
        }, 1200);
      } else {
        console.log('%c✅ 已按答案勾选。核对无误后手动点「提交」（想让我自动提交，在 answers.json 里加 "autosubmit": true）',
          'color:#4CAF50;font-weight:bold');
      }
    })
    .catch((e) => console.error('%c❌ 回填失败：' + e.message + '\n先把题目发给我（fetch quiz-dump.js），等我写好 answers.json 再执行本脚本',
      'color:#F44336;font-weight:bold'));
})();
