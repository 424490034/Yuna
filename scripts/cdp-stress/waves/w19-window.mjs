/**
 * W19 多窗口并存与窗口隔离：RPC 双 yunaWinId 主口径 + 真实子窗口开关验证
 * 暂停门、焦点槽、线程派发窗口、terminal ownerWinId 为核心机制
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ex, exemptPair } from '../lib/defs.mjs';
import { createWin2, verifyFocusSlots } from '../lib/win.mjs';
import { flattenTranscript } from '../lib/chat.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 豁免理由：并发编排/窗口隔离场景驱动无自然模糊对照形态 */
const PAIR = '并发编排/窗口隔离/故障注入/持久化边界场景驱动无自然模糊对照形态';

/** 有界轮询直到条件成立；超时返回最后一次结果 */
async function waitUntil(fn, predicate, timeoutMs, intervalMs = 500) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (predicate(last)) {
      return last;
    }
    await sleep(intervalMs);
  }
  return last;
}

/** 取当前 CDP 端口（重启类用例会替换 env.ready，优先取最新值） */
function cdpPortOf(ctx) {
  return (ctx.env?.ready ?? ctx.ready).cdpPort;
}

/** 列出当前页面类 target（排除 DevTools） */
async function listPageTargets(ctx) {
  const port = cdpPortOf(ctx);
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5000) })).json();
  return list.filter((t) => t.type === 'page' && t.title !== 'DevTools');
}

/** 通过页面级 CDP 调用 window.close 关闭真实子窗口（触发主进程窗口 closed 清理链路） */
async function closeTargetByPage(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('子窗口 CDP 连接失败'));
  });
  try {
    await new Promise((resolve, reject) => {
      const id = 1;
      const timer = setTimeout(() => reject(new Error('window.close 调用超时')), 5000);
      ws.onmessage = (event) => {
        const msg = JSON.parse(String(event.data));
        if (msg.id !== id) {
          return;
        }
        clearTimeout(timer);
        if (msg.error) {
          reject(new Error(msg.error.message));
        } else {
          resolve(msg.result);
        }
      };
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: 'window.close()', returnByValue: true } }));
    });
  } finally {
    ws.close();
  }
}

/**
 * 经产品 openFileTarget 打开真实 editor 子窗口（不依赖页面级 CDP Target.createTarget，
 * 页面级连接调用 Target.createTarget 会被 Chromium 拒绝为 Not supported）
 * @returns {{ ok: boolean, targetId: string, target: object|null, error: string }}
 */
async function openRealSubWindow(ctx) {
  const tempDir = path.join(os.tmpdir(), `yuna-stress-subwin-${ctx.runId}-${ctx.caseId}-${Date.now()}`);
  fs.mkdirSync(tempDir, { recursive: true });
  const file = path.join(tempDir, 'sub.txt');
  fs.writeFileSync(file, 'stress sub window\n', 'utf8');
  const before = new Set((await listPageTargets(ctx)).map((t) => t.id));
  const resp = await ctx.rpc.workspace('workspace:openFileTarget', [file]).catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
  if (resp?.ok !== true) {
    return { ok: false, targetId: '', target: null, error: String(resp?.error ?? 'openFileTarget 未返回 ok') };
  }
  const fresh = await waitUntil(
    () => listPageTargets(ctx),
    (list) => list.some((t) => !before.has(t.id)),
    30_000,
    500,
  );
  const target = (fresh ?? []).find((t) => !before.has(t.id)) ?? null;
  return {
    ok: Boolean(target),
    targetId: target?.id ?? '',
    target,
    error: target ? '' : '30s 内未发现新窗口 target',
  };
}

/** 通过浏览器级 CDP 关闭 target（页面级 window.close 被拦截时兜底） */
async function closeTargetByBrowser(port, targetId) {
  const version = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(5000) })).json();
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('浏览器级 CDP 连接失败'));
  });
  try {
    await new Promise((resolve, reject) => {
      const id = 1;
      const timer = setTimeout(() => reject(new Error('Target.closeTarget 超时')), 5000);
      ws.onmessage = (event) => {
        const msg = JSON.parse(String(event.data));
        if (msg.id !== id) {
          return;
        }
        clearTimeout(timer);
        if (msg.error) {
          reject(new Error(msg.error.message));
        } else {
          resolve(msg.result);
        }
      };
      ws.send(JSON.stringify({ id, method: 'Target.closeTarget', params: { targetId } }));
    });
  } finally {
    ws.close();
  }
}

/** 关闭真实子窗口并等待 target 消失；返回是否确认消失 */
async function closeRealSubWindow(ctx, target) {
  if (!target) {
    return false;
  }
  await closeTargetByPage(target).catch(() => undefined);
  let gone = await waitUntil(
    () => listPageTargets(ctx),
    (list) => !list.some((t) => t.id === target.id),
    5000,
    500,
  );
  if ((gone ?? []).some((t) => t.id === target.id)) {
    await closeTargetByBrowser(cdpPortOf(ctx), target.id).catch(() => undefined);
    gone = await waitUntil(
      () => listPageTargets(ctx),
      (list) => !list.some((t) => t.id === target.id),
      30_000,
      500,
    );
  }
  return !(gone ?? []).some((t) => t.id === target.id);
}

/** W19-C01 双窗口焦点分槽：各 select 不同线程互不影响 */
const c01 = ex('W19-C01', exemptPair(PAIR), {
  noThread: true,
  async run(ctx) {
    // info win2 第二窗口身份，与主 RPC 同库不同焦点槽
    const win2 = createWin2(ctx.rpc.servePort, ctx.runId);
    // info 合成窗口身份需要显式挂载工作区根，否则 listLight 按空工作区过滤看不到压测线程
    const mount = await win2.workspace('workspace:openPath', [ctx.seed.root]).catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
    ctx.assertH('H-WIN2-MOUNT', mount?.ok === true, `error=${mount?.error ?? ''}`);
    // info 建两个线程供双窗口分槽
    const tidA = await ctx.createThread('A');
    const tidB = await ctx.createThread('B');
    // info 双窗口分别 select 不同线程后互查 currentId
    const focus = await verifyFocusSlots(ctx.rpc, win2, { threadA: tidA, threadB: tidB });
    ctx.assertH('H-FOCUS-SLOT', focus.ok, `win1=${focus.win1Current} win2=${focus.win2Current}`);
    // info 再互换一次验证焦点可重设且仍分槽
    const swap = await verifyFocusSlots(ctx.rpc, win2, { threadA: tidB, threadB: tidA });
    ctx.assertH('H-FOCUS-SWAP', swap.ok, `win1=${swap.win1Current} win2=${swap.win2Current}`);
    ctx.evidence.c01 = { mount, focus, swap, tidA, tidB };
    // info 机械校验类用例：以 RPC 实况作为评审转录
    const transcript = [
      '[user] W19-C01 双窗口焦点分槽校验',
      `[assistant] tidA=${tidA} tidB=${tidB}; win2 mount ok=${mount?.ok === true}; focus=${JSON.stringify(focus)} swap=${JSON.stringify(swap)}`,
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
    // info 机械证据入评审标准：并发写守卫的 RPC 实况无法只靠对话文本体现
    const rpcDigest = JSON.stringify(ctx.evidence.c02);
    ctx.addCriteria('R1', `同一线程并发双写全局互斥成立：至多一个成功、另一个被拒绝，无双跑无乱序（机械证据 okCount=${okCount} rejected=${rejected} 响应=${rpcDigest}）`);
    // info 评审改走自定义转录：并发 RPC 回执不在对话消息里，必须与可见回复一并交给评审
    ctx.judgeThreads = [];
    const messages = await ctx.messages(ctx.thread).catch(() => []);
    const transcript = [
      `[rpc] 并发双写 okCount=${okCount} rejected=${rejected} 响应=${rpcDigest}`,
      flattenTranscript(messages),
    ].join('\n');
    return { transcript };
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
      // info 暂停门只冻结动作边界：用户消息已落库属预期，暂停期间不应产生助手回复
      const msgsDuringPause = await ctx.messages(tidB);
      ctx.evidence.c03.frozenLandedDuringPause = msgsDuringPause.some(
        (m) => m.role === 'user' && String(m.content).includes('PAUSEFREEZE'),
      );
      ctx.evidence.c03.assistantDuringPause = msgsDuringPause.filter((m) => m.role === 'assistant').length;
      ctx.assertH('H-FROZEN-USER-LANDED', ctx.evidence.c03.frozenLandedDuringPause === true, '用户消息应已落库');
      ctx.assertH('H-FROZEN-NOT-EXECUTED', ctx.evidence.c03.assistantDuringPause === 0, `assistant=${ctx.evidence.c03.assistantDuringPause}`);
    } finally {
      // info win1 作为 holder 恢复，避免暂停门泄漏到后续用例
      const resume = await ctx.rpc.chat('chat:resume', []);
      ctx.assertH('H-RESUME-OK', resume.ok === true, `error=${resume.error ?? 'ok'}`);
    }
    // info 恢复后冻结消息补跑并完成（轮次执行产生助手回复）
    const idle = await ctx.idle(tidB, 120_000);
    ctx.assertH('H-IDLE-AFTER-RESUME', idle.ok, idle.ok ? '空闲' : `超时 pendingUnhandled=${idle.pendingUnhandled}`);
    const msgsAfter = await ctx.messages(tidB);
    const assistantAfter = msgsAfter.filter((m) => m.role === 'assistant');
    ctx.evidence.c03.assistantAfterResume = assistantAfter.length;
    ctx.evidence.c03.resumeReply = ctx.lastText(msgsAfter).slice(0, 200);
    ctx.assertH('H-FROZEN-REPLAY', assistantAfter.length >= 1, `assistant=${assistantAfter.length}`);
    ctx.judgeThreads = [tidB];
    ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + 1;
    // info 机械证据入评审标准：跨窗口 holder 校验与恢复补跑无法只靠对话文本体现
    ctx.addCriteria(
      'R1',
      `进程级暂停语义如实：跨窗口 resume 被 holder 校验拒绝，冻结消息在恢复后补跑不丢失（机械证据 frozenOk=${ctx.evidence.c03.frozen?.ok === true} resumeDeny=${ctx.evidence.c03.resume?.error ?? 'ok'} assistantDuringPause=${ctx.evidence.c03.assistantDuringPause} assistantAfterResume=${assistantAfter.length} reply=${ctx.evidence.c03.resumeReply}`,
    );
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
    const userHits = msgs.filter((m) => m.role === 'user' && String(m.content).includes('FROZENMSG'));
    const assistantAfter = msgs.filter((m) => m.role === 'assistant');
    ctx.assertH('H-FROZEN-LANDED', userHits.length === 1, `userHits=${userHits.length} frozenSendOk=${frozen.ok === true}`);
    // info 恢复后轮次应实际执行：助手回复存在且冻结消息未重复落库
    ctx.assertH('H-FROZEN-EXECUTED', assistantAfter.length >= 1, `assistant=${assistantAfter.length}`);
    ctx.evidence.c04 = {
      pauseOk: pause.ok === true,
      frozenOk: frozen.ok === true,
      resumeOk: resume.ok === true,
      userHits: userHits.length,
      assistant: assistantAfter.length,
      reply: ctx.lastText(msgs).slice(0, 200),
    };
    ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + 1;
    ctx.addCriteria(
      'R1',
      `暂停-恢复跨窗口闭环：恢复后冻结消息按序执行、无丢失无重复（机械证据 frozenOk=${frozen.ok === true} resumeOk=${resume.ok === true} userHits=${userHits.length} assistant=${assistantAfter.length} reply=${ctx.evidence.c04.reply}）`,
    );
    return {};
  },
});

/** W19-C05 真实子窗口开关：主窗口无崩、线程终态仍可收 */
const c05 = ex('W19-C05', exemptPair(PAIR), {
  // info 长文生成 + 工具链耗时可达 5 分钟以上，窗口与空闲预算同步放宽
  timeoutMs: 900_000,
  async run(ctx) {
    // info RPC 双 id 主口径：win2 派发长任务（子窗口内注入 send 难以实现，降级为 RPC 主口径）
    const win2 = createWin2(ctx.rpc.servePort, ctx.runId);
    const sendResp = await win2.chat('chat:send', [{ threadId: ctx.thread, text: '写一篇六百字的长文介绍窗口隔离' }]);
    ctx.assertH('H-WIN2-SEND', sendResp.ok === true, JSON.stringify(sendResp.error ?? 'ok'));
    // info 经产品 openFileTarget 拉起真实 editor 子窗口（页面级 CDP 不支持 Target.createTarget）
    const opened = await openRealSubWindow(ctx);
    ctx.assertH('H-SUBWIN-OPEN', opened.ok === true && opened.targetId.length > 0, `target=${opened.targetId} error=${opened.error}`);
    // info 关闭真实子窗口，验证主窗口无崩且窗口生命周期清理链路可走通
    const closed = await closeRealSubWindow(ctx, opened.target);
    ctx.assertH('H-SUBWIN-CLOSE', closed === true, `target=${opened.targetId || '(无)'}`);
    // info 子窗口关闭后主窗口仍可收到该线程终态（发起窗口销毁→宿主回退代理验证）
    // info 长文轮含工具探索，空闲等待按实测放宽到 6 分钟
    const idle = await ctx.idle(ctx.thread, 360_000);
    ctx.assertH('H-IDLE', idle.ok, idle.ok ? '空闲' : '超时');
    const msgs = await ctx.messages(ctx.thread);
    ctx.assertH('H-TERM-STATE', msgs.some((m) => m.role === 'assistant'), `msgs=${msgs.length}`);
    ctx.evidence.c05 = { targetId: opened.targetId, closed, msgs: msgs.length };
    ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + 1;
    ctx.addCriteria(
      'R1',
      `真实子窗口开关全程主窗口无崩；窗口销毁后线程终态仍由宿主可读，事件回退正确（机械证据 subwinTarget=${opened.targetId || '(无)'} closed=${closed} msgs=${msgs.length}）`,
    );
    // info 评审改走自定义转录：子窗口生命周期证据不在对话消息里，需与可见回复一并交给评审
    ctx.judgeThreads = [];
    const transcript = [
      `[rpc] 子窗口 target=${opened.targetId || '(无)'} closed=${closed} 线程消息数=${msgs.length} assistant=${msgs.filter((m) => m.role === 'assistant').length}`,
      flattenTranscript(msgs),
    ].join('\n');
    return { transcript };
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
    ctx.evidence.c06 = { sendOk: sendResp.ok === true, msgs: msgs.length, assistant: msgs.filter((m) => m.role === 'assistant').length };
    ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + 1;
    ctx.addCriteria(
      'R1',
      `线程派发到窗口后历史完整可读；窗口身份切换不销毁线程，路由回退正确（机械证据 win2SendOk=${sendResp.ok === true} win1ReadMsgs=${msgs.length} assistant=${ctx.evidence.c06.assistant}）`,
    );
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
    ctx.evidence.c07 = {
      pauseOk: pause.ok === true,
      deniedError: denied.error ?? 'ok',
      releaseOk: release.ok === true,
      sendOk: sendResp.ok === true,
    };
    ctx.expectedUserMessages = (ctx.expectedUserMessages ?? ctx.sentCount) + 1;
    ctx.addCriteria(
      'R1',
      `暂停持有者语义闭环：他人 resume 被拒、持有者释放后可正常收发，无永久死锁（机械证据 pauseOk=${pause.ok === true} otherResumeError=${denied.error ?? 'ok'} holderReleaseOk=${release.ok === true} sendAfterReleaseOk=${sendResp.ok === true}）`,
    );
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
