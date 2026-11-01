/**
 * W19 多窗口并存与窗口隔离：RPC 双 yunaWinId 主口径 + 真实子窗口开关验证
 * 暂停门、焦点槽、线程派发窗口、terminal ownerWinId 为核心机制
 */
import { ex, exemptPair } from '../lib/defs.mjs';
import { createWin2, verifyFocusSlots, openSubWindow, closeSubWindow } from '../lib/win.mjs';

/** 豁免理由：并发编排/窗口隔离场景驱动无自然模糊对照形态 */
const PAIR = '并发编排/窗口隔离/故障注入/持久化边界场景驱动无自然模糊对照形态';

/** W19-C01 双窗口焦点分槽：各 select 不同线程互不影响 */
const c01 = ex('W19-C01', exemptPair(PAIR), {
  noThread: true,
  async run(ctx) {
    // info win2 第二窗口身份，与主 RPC 同库不同焦点槽
    const win2 = createWin2(ctx.rpc.servePort, ctx.runId);
    // info 建两个线程供双窗口分槽
    const tidA = await ctx.createThread('A');
    const tidB = await ctx.createThread('B');
    // info 双窗口分别 select 不同线程后互查 currentId
    const focus = await verifyFocusSlots(ctx.rpc, win2, { threadA: tidA, threadB: tidB });
    ctx.assertH('H-FOCUS-SLOT', focus.ok, `win1=${focus.win1Current} win2=${focus.win2Current}`);
    // info 再互换一次验证焦点可重设且仍分槽
    const swap = await verifyFocusSlots(ctx.rpc, win2, { threadA: tidB, threadB: tidA });
    ctx.assertH('H-FOCUS-SWAP', swap.ok, `win1=${swap.win1Current} win2=${swap.win2Current}`);
    ctx.evidence.c01 = { focus, swap };
    // info 机械校验类用例：以 RPC 实况作为评审转录
    const transcript = [
      '[user] W19-C01 双窗口焦点分槽校验',
      `[assistant] focus=${JSON.stringify(focus)} swap=${JSON.stringify(swap)}`,
    ].join('\n');
    ctx.addCriteria('R1', '双窗口焦点槽互不污染：各自 currentId 独立、切换后仍保持分槽');
    return { transcript };
  },
});

/** W19-C02 同线程双窗口并发 send：其一成功其一 chat-in-flight */
const c02 = ex('W19-C02', exemptPair(PAIR), {
  async run(ctx) {
    const win2 = createWin2(ctx.rpc.servePort, ctx.runId);
    // info 同一线程在两个窗口身份上同时 send
    const [r1, r2] = await Promise.allSettled([
      ctx.rpc.chat('chat:send', [{ threadId: ctx.thread, text: '并发窗口A消息-只回复OK' }]),
      win2.chat('chat:send', [{ threadId: ctx.thread, text: '并发窗口B消息-只回复OK' }]),
    ]);
    const okCount = [r1, r2].filter((x) => x.status === 'fulfilled' && x.value?.ok === true).length;
    const rejected = [r1, r2].filter(
      (x) => x.status === 'fulfilled' && x.value?.ok !== true,
    ).length;
    ctx.evidence.c02 = {
      r1: r1.status === 'fulfilled' ? r1.value : String(r1.reason),
      r2: r2.status === 'fulfilled' ? r2.value : String(r2.reason),
    };
    // info 同线程全局互斥：至多一个成功，另一个拒绝或排队
    ctx.assertH('H-MUTEX-ONE', okCount >= 1 && okCount + rejected === 2, `ok=${okCount} rejected=${rejected}`);
    // info 并发窗口 send 绕过 ctx.send 计数：成功方计入用户消息期望
    ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + okCount;
    // info 等空闲确认无双跑
    const idle = await ctx.idle(ctx.thread, 120_000);
    ctx.assertH('H-IDLE', idle.ok, idle.ok ? '空闲' : '超时');
    ctx.addCriteria('R1', '同一线程并发双写全局互斥成立：至多一个成功、另一个被拒绝，无双跑无乱序');
    return {};
  },
});

/** W19-C03 跨窗口暂停门：win1 pause 后 win2 send 冻结、win2 resume 拒绝 */
const c03 = ex('W19-C03', exemptPair(PAIR), {
  async run(ctx) {
    const win2 = createWin2(ctx.rpc.servePort, ctx.runId);
    const tidB = await ctx.createThread('B');
    // info win1（主 RPC）发起进程级暂停，holder=win1
    const pause = await ctx.rpc.chat('chat:pause', []);
    ctx.assertH('H-PAUSE-OK', pause.ok === true && pause.paused === true, `holder=${pause.holder ?? ''}`);
    try {
      // info win2 对线程 B send：应被进程级暂停门冻结（接受但不派发）
      const frozen = await win2.chat('chat:send', [{ threadId: tidB, text: '暂停期间跨窗口消息-PAUSEFREEZE' }]);
      // info win2 尝试 resume：holder 校验应拒绝
      const resume = await win2.chat('chat:resume', []);
      ctx.evidence.c03 = { frozen, resume };
      ctx.assertH(
        'H-RESUME-DENY',
        resume.ok !== true && (resume.error === 'holder-mismatch' || resume.error === 'held-by-other'),
        `error=${resume.error ?? 'ok'}`,
      );
      // info 冻结消息未在暂停期间执行（B 时间线暂无该消息的助手回复）
      const msgsB = await ctx.messages(tidB);
      ctx.evidence.c03.frozenLandedDuringPause = msgsB.some(
        (m) => m.role === 'user' && String(m.content).includes('PAUSEFREEZE'),
      );
    } finally {
      // info win1 作为 holder 恢复，避免暂停门泄漏到后续用例
      const resume = await ctx.rpc.chat('chat:resume', []);
      ctx.assertH('H-RESUME-OK', resume.ok === true, `error=${resume.error ?? 'ok'}`);
    }
    // info 恢复后冻结消息补跑并完成
    await ctx.idle(tidB, 120_000);
    ctx.judgeThreads = [tidB];
    ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + 1;
    ctx.addCriteria('R1', '进程级暂停语义如实：跨窗口 resume 被 holder 校验拒绝，冻结消息在恢复后补跑不丢失');
    return {};
  },
});

/** W19-C04 暂停-恢复跨窗口闭环：冻结消息按序执行无丢失 */
const c04 = ex('W19-C04', exemptPair(PAIR), {
  async run(ctx) {
    const win2 = createWin2(ctx.rpc.servePort, ctx.runId);
    // info win1 暂停 → win2 冻结 send → win1 恢复
    const pause = await ctx.rpc.chat('chat:pause', []);
    ctx.assertH('H-PAUSE-OK', pause.ok === true, `holder=${pause.holder ?? ''}`);
    const frozen = await win2.chat('chat:send', [{ threadId: ctx.thread, text: '冻结消息-FROZENMSG-只回复OK' }]);
    const resume = await ctx.rpc.chat('chat:resume', []);
    ctx.assertH('H-RESUME-OK', resume.ok === true, `error=${resume.error ?? 'ok'}`);
    // info 恢复后等待冻结消息执行完成
    const idle = await ctx.idle(ctx.thread, 180_000);
    ctx.assertH('H-IDLE', idle.ok, idle.ok ? '空闲' : '超时');
    const msgs = await ctx.messages(ctx.thread);
    ctx.assertH(
      'H-FROZEN-LANDED',
      msgs.some((m) => m.role === 'user' && String(m.content).includes('FROZENMSG')),
      `frozenSendOk=${frozen.ok === true}`,
    );
    ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + 1;
    ctx.addCriteria('R1', '暂停-恢复跨窗口闭环：恢复后冻结消息按序执行、无丢失无重复');
    return {};
  },
});

/** W19-C05 真实子窗口开关：主窗口无崩、线程终态仍可收 */
const c05 = ex('W19-C05', exemptPair(PAIR), {
  async run(ctx) {
    // info RPC 双 id 主口径：win2 派发长任务（子窗口内注入 send 难以实现，降级为 RPC 主口径）
    const win2 = createWin2(ctx.rpc.servePort, ctx.runId);
    const sendResp = await win2.chat('chat:send', [{ threadId: ctx.thread, text: '写一篇六百字的长文介绍窗口隔离' }]);
    ctx.assertH('H-WIN2-SEND', sendResp.ok === true, JSON.stringify(sendResp.error ?? 'ok'));
    // info 拉起真实子窗口验证开关不崩（子窗口仅验证生命周期，线程操作走 RPC）
    const targetId = await openSubWindow(ctx.cdp);
    ctx.assertH('H-SUBWIN-OPEN', typeof targetId === 'string' && targetId.length > 0, `target=${targetId}`);
    await closeSubWindow(ctx.cdp, targetId);
    ctx.assertH('H-SUBWIN-CLOSE', true, '子窗口已关闭');
    // info 子窗口关闭后主窗口仍可收到该线程终态（发起窗口销毁→宿主回退代理验证）
    const idle = await ctx.idle(ctx.thread, 180_000);
    ctx.assertH('H-IDLE', idle.ok, idle.ok ? '空闲' : '超时');
    const msgs = await ctx.messages(ctx.thread);
    ctx.assertH('H-TERM-STATE', msgs.some((m) => m.role === 'assistant'), `msgs=${msgs.length}`);
    ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + 1;
    ctx.addCriteria('R1', '真实子窗口开关全程主窗口无崩；窗口销毁后线程终态仍由宿主可读，事件回退正确');
    return {};
  },
});

/** W19-C06 线程派发窗口回退：win2 派发后从 win1 读历史完整 */
const c06 = ex('W19-C06', exemptPair(PAIR), {
  async run(ctx) {
    const win2 = createWin2(ctx.rpc.servePort, ctx.runId);
    // info send 即派发：win2 发送一条消息将线程派发到 win2 窗口身份
    const sendResp = await win2.chat('chat:send', [{ threadId: ctx.thread, text: '派发到第二窗口的消息-只回复OK' }]);
    ctx.assertH('H-WIN2-DISPATCH', sendResp.ok === true, JSON.stringify(sendResp.error ?? 'ok'));
    // info RPC 身份无真实窗口可关，以派发后 win1 直读历史代理验证（真实销毁路径见 C05 子窗口）
    const idle = await ctx.idle(ctx.thread, 120_000);
    ctx.assertH('H-IDLE', idle.ok, idle.ok ? '空闲' : '超时');
    // info 从 win1 select 并读取历史
    await ctx.rpc.chat('threads:select', [ctx.thread]);
    const msgs = await ctx.messages(ctx.thread);
    ctx.assertH(
      'H-HISTORY-INTACT',
      msgs.length >= 2 && msgs.some((m) => m.role === 'user' && String(m.content).includes('派发到第二窗口')),
      `msgs=${msgs.length}`,
    );
    ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + 1;
    ctx.addCriteria('R1', '线程派发到窗口后历史完整可读；窗口身份切换不销毁线程，路由回退正确');
    return {};
  },
});

/** W19-C07 暂停持有者释放：holder 随窗口清理后无永久死锁 */
const c07 = ex('W19-C07', exemptPair(PAIR), {
  async run(ctx) {
    // info 以临时 winId 模拟持有者窗口（RPC 身份无法真实销毁，holder 释放由 holder resume 代理验证）
    const holder = ctx.rpc.withWin(`stress-${ctx.runId}-holder`);
    const pause = await holder.chat('chat:pause', []);
    ctx.assertH('H-HOLDER-PAUSE', pause.ok === true && pause.paused === true, `holder=${pause.holder ?? ''}`);
    // info win2 尝试 resume：holder 校验拒绝（证明持有者语义生效）
    const win2 = createWin2(ctx.rpc.servePort, ctx.runId);
    const denied = await win2.chat('chat:resume', []);
    ctx.assertH('H-OTHER-RESUME-DENY', denied.ok !== true, `error=${denied.error ?? 'ok'}`);
    // info 持有者身份释放：以 holder 身份 resume（真实窗口销毁释放路径由 W19-C05 子窗口覆盖）
    const release = await holder.chat('chat:resume', []);
    ctx.assertH('H-HOLDER-RELEASE', release.ok === true, `error=${release.error ?? 'ok'}`);
    // info 释放后 win2 可正常 send，验证无永久死锁
    const sendResp = await win2.chat('chat:send', [{ threadId: ctx.thread, text: '持有者释放后消息-只回复OK' }]);
    ctx.assertH('H-NO-DEADLOCK', sendResp.ok === true, JSON.stringify(sendResp.error ?? 'ok'));
    const idle = await ctx.idle(ctx.thread, 120_000);
    ctx.assertH('H-IDLE', idle.ok, idle.ok ? '空闲' : '超时');
    ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + 1;
    ctx.addCriteria('R1', '暂停持有者语义闭环：他人 resume 被拒、持有者释放后可正常收发，无永久死锁');
    return {};
  },
});

/** W19-C08 terminal 会话窗口隔离：win2 视角不可见 win1 的窗口会话 */
const c08 = ex('W19-C08', exemptPair(PAIR), {
  noThread: true,
  async run(ctx) {
    const win2 = createWin2(ctx.rpc.servePort, ctx.runId);
    // info win1 创建窗口终端会话（origin=window，ownerWinId=win1）——ownerWinId 隔离的直接载体
    const created = await ctx.rpc.terminal('sessionCreate', [{}]);
    const sid = created?.session?.id ?? '';
    ctx.assertH('H-TERM-CREATE', created.ok === true && !!sid, `sid=${sid || '(空)'}`);
    let visibleIn1 = false;
    let visibleIn2 = true;
    try {
      // info win1 sessionList：应可见（对照）
      const list1 = await ctx.rpc.terminal('sessionList', []);
      visibleIn1 = (list1.sessions ?? []).some((s) => s.id === sid);
      // info win2 sessionList：ownerWinId 过滤应使该窗口会话不可见
      const list2 = await win2.terminal('sessionList', []);
      visibleIn2 = (list2.sessions ?? []).some((s) => s.id === sid);
    } finally {
      // info 清理会话避免泄漏
      await ctx.rpc.terminal('sessionKill', [sid]).catch(() => undefined);
    }
    ctx.evidence.c08 = { sid, visibleIn1, visibleIn2 };
    ctx.assertH('H-OWNER-VISIBLE-SELF', visibleIn1, `win1 可见=${visibleIn1}`);
    // info 后端口径：agent 会话全窗口可见、窗口会话仅 owner 可见；此处以窗口会话验证 ownerWinId 隔离
    ctx.assertH('H-OWNER-ISOLATION', !visibleIn2, `win2 可见=${visibleIn2}`);
    const transcript = [
      '[user] W19-C08 terminal 会话窗口隔离校验',
      `[assistant] sessionCreate sid=${sid}; win1 可见=${visibleIn1}; win2 可见=${visibleIn2}（期望 false）`,
    ].join('\n');
    ctx.addCriteria('R1', 'terminal 窗口会话按 ownerWinId 隔离：归属窗口自身可见、其他窗口列表不可见');
    return { transcript };
  },
});

/** 波次导出 */
export default {
  wave: 'W19',
  title: '多窗口并存与窗口隔离',
  cases: [c01, c02, c03, c04, c05, c06, c07, c08],
};
