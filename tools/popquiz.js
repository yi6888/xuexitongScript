// 视频内弹题自动应答器 v4
// 注入：fetch('http://127.0.0.1:37842/popquiz.js').then(r=>r.text()).then(eval)
//
// 设计：回到 v1 的直线逻辑 —— 抓题 → 选答案 → 点一次提交。不做提交后判定、不翻答案、不重试。
// 只新增两件事：
//   1. 按题干指纹去重：同一道题只答一次，避免视频回退重弹时反复提交（v2/v3 的死循环根源）
//   2. 新题区分：题干变了就是新题，立刻处理；题干没变就静默跳过
// 保留：章节测验页自动让位给 xt.js
(function () {
  const CTX = '__xuexitongPopQuiz';
  const KIND = /(判断题|单选题|多选题)/;
  const SUBMIT_BTN = /^(提交|确定|确认)$/;
  const CLOSE_BTN = /^(继续|继续观看|继续学习|确定|关闭|知道了|下一题)$/;

  if (window[CTX] && window[CTX].timer) {
    clearInterval(window[CTX].timer);
    console.log('%c已停止旧的弹题应答循环，重新启动', 'color:#FF9800');
  }

  const state = {
    timer: null,
    busy: false,
    answered: new Map(),   // 题干指纹 -> { letters, at }
    failCount: new Map(),  // 题干指纹 -> 连续失败次数（瞬时错误允许重试，连续 2 次才放弃）
    lastStem: '',
    count: 0, ok: 0, skipped: 0, failed: 0,
  };

  const txt = (el) => ((el && el.innerText) || '').replace(/\s+/g, ' ').trim();
  const vis = (el) => !!el && el.getClientRects().length > 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function docs() {
    const out = [];
    (function walk(d, n) {
      if (!d || n > 3 || out.includes(d)) return;
      out.push(d);
      d.querySelectorAll('iframe').forEach((f) => {
        try { walk(f.contentDocument, n + 1); } catch (_) {}
      });
    })(document, 0);
    return out;
  }

  function optionsOf(card) {
    let els = Array.from(card.querySelectorAll('li, label, .option, .optionLi, [class*="option"]'))
      .filter((el) => vis(el) && txt(el) && txt(el).length <= 300);
    els = els.filter((el) => !els.some((o) => o !== el && o.contains(el)));
    const lettered = els.filter((el) => /^[A-H]/.test(txt(el)));
    if (lettered.length >= 2) return { els: lettered.slice(0, 8) };
    const inputs = Array.from(card.querySelectorAll('input[type=radio], input[type=checkbox]'));
    if (inputs.length >= 2) return { els: inputs.slice(0, 8).map((i) => i.closest('label') || i.parentElement), inputs: inputs.slice(0, 8) };
    return { els: els.slice(0, 8) };
  }

  function findBtn(root, re) {
    if (!root) return null;
    const all = Array.from(root.querySelectorAll('a, button, input[type=button], input[type=submit], div, span'));
    const hit = all.filter((el) => vis(el) && re.test(txt(el)));
    return hit[hit.length - 1] || null;
  }

  function isChapterTestStep() {
    const a = window.__xuexitongConsoleDeepSeek;
    if (a && typeof a._isChapterTest === 'function') {
      try { if (a._isChapterTest()) return true; } catch (_) {}
    }
    const cardsFrame = Array.from(document.querySelectorAll('iframe[src*="/knowledge/cards"]'))
      .find((frame) => frame.getClientRects().length > 0);
    if (cardsFrame) {
      try {
        if (new URL(cardsFrame.getAttribute('src'), location.href).searchParams.get('num') === '1') return true;
      } catch (_) {}
    }
    const prevTitle = document.getElementsByClassName('prev_title')[0];
    const title = prevTitle ? (prevTitle.title || prevTitle.textContent || '').trim() : '';
    return title === '章节测验';
  }

  function hasVisibleVideo() {
    for (const d of docs()) {
      for (const v of d.querySelectorAll('video')) if (v.getClientRects().length > 0) return true;
    }
    return false;
  }

  function findPop() {
    if (isChapterTestStep()) return null;      // 章节测验归 xt.js
    if (!hasVisibleVideo()) return null;       // 只在视频页动手
    for (const d of docs()) {
      const cands = Array.from(d.querySelectorAll('div, form, section')).filter((el) => {
        if (!vis(el)) return false;
        const t = txt(el);
        return t && t.length < 1500 && KIND.test(t) && /(提交|确定|继续)/.test(t);
      });
      const inner = cands.filter((el) => !cands.some((o) => o !== el && el.contains(o)));
      for (const card of inner) {
        if ((txt(card).match(new RegExp(KIND.source, 'g')) || []).length > 1) continue;  // 多题＝测验页
        const pack = optionsOf(card);
        if (pack.els.length < 2) continue;
        const submit = findBtn(card, SUBMIT_BTN);
        if (!submit) continue;
        return { doc: d, card, pack, submit };
      }
    }
    return null;
  }

  function stemOf(card, els) {
    let full = txt(card);
    const first = els.length ? txt(els[0]) : '';
    if (first && full.includes(first)) full = full.slice(0, full.indexOf(first));
    return full
      .replace(KIND, '')
      .replace(/^\s*\d+\s*[.、．]?\s*/, '')
      .replace(/(提交|确定|继续观看)$/, '')
      .replace(/\s+/g, '')
      .slice(0, 400);
  }

  const letterOf = (el, i) => {
    const m = txt(el).match(/^([A-H])\s*[.、．)）]?/);
    return m ? m[1] : String.fromCharCode(65 + i);
  };

  function click(el) {
    if (!el) return false;
    ['mousedown', 'mouseup', 'click'].forEach((t) =>
      el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window })));
    if (el.click) el.click();
    return true;
  }

  // 每个选项只点一次（v3 会补点导致把已选中的又取消掉）
  function selectOnce(letters, pack) {
    const done = [];
    letters.split('').forEach((L) => {
      const idx = pack.els.findIndex((el, i) => letterOf(el, i) === L);
      if (idx < 0) { done.push(`${L}✗`); return; }
      const el = pack.els[idx];
      const input = (pack.inputs && pack.inputs[idx]) ||
        (el.querySelector && el.querySelector('input[type=radio], input[type=checkbox]'));
      click(input || el);
      done.push(`${L}✓`);
    });
    return done.join(' ');
  }

  function pauseKeepalive() {
    const a = window.__xuexitongConsoleDeepSeek;
    if (a && typeof a._clearCheckInterval === 'function') { try { a._clearCheckInterval(); } catch (_) {} }
  }
  function resumeKeepalive() {
    const a = window.__xuexitongConsoleDeepSeek;
    if (a && typeof a._startVideoMonitoring === 'function') { try { a._startVideoMonitoring(); } catch (_) {} }
    if (a) { try { a.play(); } catch (_) {} }
  }

  async function askModel(stem, kind, opts) {
    const res = await fetch('http://127.0.0.1:37842/answer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questions: [{ id: 1, type: kind, question: stem, options: opts }] }),
      signal: AbortSignal.timeout(60000),   // 无超时会挂死整个循环（busy 永久 true）
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    const ans = (data.answers || [])[0] || {};
    return [].concat(ans.letters || ans.letter || ans.answer || []).join('').toUpperCase().replace(/[^A-H]/g, '');
  }

  async function handle(pop) {
    state.busy = true;
    state.busyAt = Date.now();
    pauseKeepalive();

    const stem = stemOf(pop.card, pop.pack.els);
    const kindMatch = txt(pop.card).match(KIND);
    const kind = kindMatch ? kindMatch[1] : '单选题';
    const opts = pop.pack.els.map((el, i) => ({
      letter: letterOf(el, i),
      text: txt(el).replace(/^[A-H]\s*[.、．)）]?\s*/, '').slice(0, 300),
    }));

    state.count++;
    console.log(`%c🎯 弹题 #${state.count} [${kind}] ${stem.slice(0, 60)}`, 'color:#2196F3;font-weight:bold');
    opts.forEach((o) => console.log(`   ${o.letter}. ${o.text}`));

    try {
      const letters = await askModel(stem, kind, opts);
      if (!letters) throw new Error('模型没给出选项');

      const info = selectOnce(letters, pop.pack);
      await sleep(250);
      click(pop.submit);
      console.log(`%c→ 已选 ${letters}（${info}）并点击提交`, 'color:#4CAF50;font-weight:bold');

      // 只补一次提交（不重选、不翻答案）：有些弹层按钮要等选项生效后才可用
      await sleep(1200);
      const still = findPop();
      if (still && stemOf(still.card, still.pack.els) === stem) {
        click(still.submit);
        console.log('%c→ 弹层未关闭，补点一次提交（不重选答案）', 'color:#FF9800');
      }

      state.answered.set(stem, { letters, at: Date.now() });
      state.failCount.delete(stem);
      state.ok++;
    } catch (e) {
      state.failed++;
      const n = (state.failCount.get(stem) || 0) + 1;
      state.failCount.set(stem, n);
      console.error(`%c❌ 弹题自动应答失败（第 ${n}/2 次）：` + e.message, 'color:#F44336;font-weight:bold');
      if (n >= 2) {
        state.answered.set(stem, { letters: '', at: Date.now() });   // 连续失败才放弃，避免死循环
        console.warn('%c同一题连续失败 2 次，已放弃该题，请手动处理', 'color:#FF9800');
      }
    } finally {
      setTimeout(resumeKeepalive, 1500);
      state.busy = false;
    }
  }

  state.timer = setInterval(() => {
    // 看门狗：单次作答超过 90 秒视为挂死，强制复位，避免整个循环静默停摆
    if (state.busy && state.busyAt && Date.now() - state.busyAt > 90000) {
      console.warn('%c⏱ 看门狗：上次作答超过 90 秒未结束，强制复位并恢复播放监控', 'color:#FF9800;font-weight:bold');
      state.busy = false;
      state.busyAt = 0;
      resumeKeepalive();
    }
    if (state.busy) return;
    const pop = findPop();
    if (!pop) { state.lastStem = ''; return; }

    const stem = stemOf(pop.card, pop.pack.els);
    if (state.answered.has(stem)) {           // 同一道题：已答过，静默跳过（防回退重弹死循环）
      state.skipped++;
      return;
    }
    state.lastStem = stem;
    handle(pop);
  }, 2500);

  // ---- 工具 ----
  state.scan = () => findPop();
  state.isChapterTestStep = isChapterTestStep;
  state.forget = () => { state.answered.clear(); console.log('已清空答题记录，可重新自动作答'); };
  state.dump = () => {
    const rows = [];
    for (const d of docs()) {
      d.querySelectorAll('div, form, section, table, li, dl').forEach((el) => {
        const t = txt(el);
        if (!t || t.length > 2000 || !KIND.test(t)) return;
        rows.push({
          tag: el.tagName,
          cls: String(el.className || '(无)').slice(0, 36),
          len: t.length,
          marks: (t.match(new RegExp(KIND.source, 'g')) || []).length,
          opts: optionsOf(el).els.length,
          submit: !!findBtn(el, SUBMIT_BTN),
        });
      });
    }
    console.table(rows.slice(-15));
    if (!rows.length) console.warn('⚠ 没找到含题型字样的容器');
    return rows.length;
  };
  state.force = async () => {
    const cands = [];
    for (const d of docs()) {
      d.querySelectorAll('div, form, section, table, li, dl').forEach((el) => {
        const t = txt(el);
        if (!t || t.length > 2000 || !KIND.test(t)) return;
        const pack = optionsOf(el);
        if (pack.els.length < 2) return;
        const submit = findBtn(el, SUBMIT_BTN);
        if (!submit) return;
        cands.push({ doc: d, card: el, pack, submit, len: t.length });
      });
    }
    if (!cands.length) { console.error('❌ force: 没有候选容器，先跑 dump()'); return null; }
    cands.sort((a, b) => a.len - b.len);
    const pop = cands[0];
    state.answered.delete(stemOf(pop.card, pop.pack.els));
    console.log(`%c⚡ force 选中 <${pop.card.tagName.toLowerCase()}> 文本 ${pop.len} 字`, 'color:#9C27B0;font-weight:bold');
    await handle(pop);
    return pop;
  };

  window[CTX] = state;

  console.log('%c📌 弹题自动应答 v4（v1 逻辑：抓题→选→提交一次；同题去重、新题即答）', 'color:#4CAF50;font-weight:bold');
  console.log('   统计 window.__xuexitongPopQuiz → {count, ok, skipped, failed}');
  console.log('   手段 window.__xuexitongPopQuiz.{scan,dump,force,forget}()');
  console.log('   停止 clearInterval(window.__xuexitongPopQuiz.timer)');
})();
