// 夜间看护脚本：定时上报状态 + 卡住自救
// 注入：fetch('http://127.0.0.1:37842/nightwatch.js').then(r=>r.text()).then(eval)
(() => {
  const CTX = '__xuexitongNightwatch';
  if (window[CTX] && window[CTX].timer) {
    clearInterval(window[CTX].timer);
    console.log('%c已停止旧的夜间看护，重新启动', 'color:#FF9800');
  }

  const state = {
    timer: null,
    lastTime: -1,
    lastProgressAt: Date.now(),
    lastReportAt: 0,
    rescues: 0,
    reports: 0,
    actions: [],
  };

  const app = () => window.__xuexitongConsoleDeepSeek;
  const quiz = () => window.__xuexitongPopQuiz;

  function snapshot() {
    const a = app();
    const v = a && typeof a._getVideoEl === 'function' ? a._getVideoEl() : null;
    return {
      url: location.href.slice(0, 160),
      step: a ? a._currentStepTitle && a._currentStepTitle() : null,
      t: v ? Number(v.currentTime.toFixed(1)) : null,
      dur: v && isFinite(v.duration) ? Math.round(v.duration) : null,
      paused: v ? v.paused : null,
      rs: v ? v.readyState : null,
      ns: v ? v.networkState : null,
      err: v && v.error ? v.error.code : null,
      switching: a ? !!a._nextUnitPending : null,
      quizVisible: !!(quiz() && quiz().scan && quiz().scan()),
      quizCount: quiz() ? quiz().count : null,
      quizOk: quiz() ? quiz().ok : null,
      quizSkipped: quiz() ? quiz().skipped : null,
      quizFailed: quiz() ? quiz().failed : null,
      rescues: state.rescues,
    };
  }

  async function report(rec) {
    try {
      await fetch('http://127.0.0.1:37842/watch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(rec),
      });
      state.reports++;
    } catch (_) { /* 桥挂了就跳过，自有守护进程负责重启 */ }
  }

  // 自救：按优先级尝试恢复推进
  function rescue(rec) {
    const a = app();
    state.rescues++;
    state.actions.push(`${new Date().toLocaleTimeString()} rescue#${state.rescues} ${JSON.stringify(rec)}`);

    // 1) 弹题浮层卡着 → 清掉该题去重记录后强制作答
    const q = quiz();
    if (q && q.scan && q.scan()) {
      try { q.forget(); } catch (_) {}
      if (typeof q.force === 'function') { q.force(); return 'force-popquiz'; }
    }
    // 2) 播到片尾（时长已到）→ 必须优先推下一节；否则 play() 会从头重播，白看一遍
    const nearEnd = rec.t !== null && rec.dur && rec.t >= rec.dur - 1.5;
    if (nearEnd && a) {
      try {
        if (typeof a._afterVideoEnded === 'function') a._afterVideoEnded();
        else a.nextUnit();
      } catch (_) {}
      return 'nextUnit';
    }
    // 3) 中途暂停 → 恢复播放
    if (rec.paused === true && a) {
      try { a.play(); } catch (_) {}
      return 'play';
    }
    // 4) 网络错误 → 重新加载视频元素
    if (rec.err === 2 || rec.err === 4 || rec.ns === 3) {
      try {
        const v = a._getVideoEl && a._getVideoEl();
        if (v) { v.referrerPolicy = 'unsafe-url'; v.load(); v.play().catch(() => {}); }
      } catch (_) {}
      return 'reload-media';
    }
    // 5) 兜底 → 重跑主脚本
    try { a && a.play && a.play(); } catch (_) {}
    return 'replay';
  }

  state.timer = setInterval(() => {
    const a = app();
    if (!a) {
      // 主脚本丢了（整页跳转后未恢复）→ 重新注入
      if (Date.now() - state.lastReportAt > 60000) {
        state.lastReportAt = Date.now();
        console.warn('%c夜间看护：主脚本不存在，尝试重新注入', 'color:#FF9800');
        fetch('http://127.0.0.1:37842/xt.js').then((r) => r.text()).then(eval).catch(() => {});
        fetch('http://127.0.0.1:37842/popquiz.js').then((r) => r.text()).then(eval).catch(() => {});
      }
      return;
    }

    const rec = snapshot();

    // 进度跟踪
    if (rec.t !== null && rec.t !== state.lastTime) {
      state.lastTime = rec.t;
      state.lastProgressAt = Date.now();
    }
    rec.idleSec = Math.round((Date.now() - state.lastProgressAt) / 1000);

    // 每 60 秒上报一次
    if (Date.now() - state.lastReportAt > 60000) {
      state.lastReportAt = Date.now();
      report(rec);
    }

    // 连续 4 分钟没有进度 → 自救
    if (rec.idleSec >= 240) {
      const action = rescue(rec);
      rec.rescue = action;
      state.lastProgressAt = Date.now();
      report(rec);
      console.warn(`%c夜间看护：已卡 ${rec.idleSec}s，执行自救 ${action}`, 'color:#FF9800;font-weight:bold');
    }
  }, 15000);

  state.snapshot = snapshot;
  state.actions = state.actions;
  window[CTX] = state;

  console.log('%c🌙 夜间看护已启动：每 60s 上报状态，连续 4 分钟无进度自动自救', 'color:#4CAF50;font-weight:bold');
  console.log('   查看：window.__xuexitongNightwatch.snapshot()');
  console.log('   动作：window.__xuexitongNightwatch.actions');
  console.log('   停止：clearInterval(window.__xuexitongNightwatch.timer)');
  report({ ...snapshot(), event: 'nightwatch-start' });
})();
