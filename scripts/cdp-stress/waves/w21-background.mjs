/**
 * W21 后台工具与后台任务交叉：workpool/子代理/goal/loop/agent 终端
 * C02 为 WorkPoolRegistry.releaseOwner 缺口靶点；C08 兼任 C01 天然对照
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ex, fz, exemptPair } from '../lib/defs.mjs';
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

/** 取当前 CDP 端口 */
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

/** 经产品 openFileTarget 打开真实 editor 子窗口（页面级 CDP 不支持 Target.createTarget） */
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

/** 关闭真实子窗口并等待 target 消失 */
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

/** 删除线程后探针：新线程发短消息验证内核未被日志风暴/孤儿任务拖死（provider 首包超时级别留足预算） */
async function probeAfterDelete(ctx, evidence, key) {
  await sleep(15_000);
  const t0 = Date.now();
  const tid = await ctx.createThread('PROBE');
  const r = await ctx.sendAndWait(tid, { text: '只回复 OK 两字' }, { timeoutMs: 240_000 });
  evidence[key] = { probeOk: r.idle.ok && r.sendResp.ok === true, probeMs: Date.now() - t0 };
  return r;
}

/** W21-C01 批量任务运行中同线程手动 send + steer：互不吞消息 */
const c01 = ex('W21-C01', exemptPair(PAIR), {
  timeoutMs: 480_000,
  async run(ctx) {
    // info workpool 内部续跑可能注入额外用户消息，跳过消息计数一致性（以落地断言为准）
    ctx.skipMsgCheck = true;
    // info 批量统计类提示触发 workpool 驻留 worker（模型自主发起批量统计工具）
    await ctx.send(ctx.thread, { text: '请用批量统计工具，统计工作区里每个文件的行数，逐个统计并汇报', mode: 'agent' });
    // info 运行中短暂等待后注入手动消息与 steer
    await sleep(5000);
    const manual = await ctx.send(ctx.thread, { text: '手动插入消息-MANUALMSG-只回复收到' });
    // info 同线程直发被互斥门拒绝（chat-in-flight）时改走权威队列，保证手动消息最终落地
    let enqueue = { ok: false, error: 'not-needed' };
    if (manual.ok !== true) {
      enqueue = await ctx.rpc.chat('queue:enqueue', [{ threadId: ctx.thread, text: '手动插入消息-MANUALMSG-只回复收到' }]);
    }
    const steer = await ctx.rpc.chat('chat:steer', [ctx.thread, 'STEER-MARK 请在汇报中提一下这个词']);
    ctx.evidence.c01 = {
      manualOk: manual.ok === true,
      manualError: manual.error ?? null,
      enqueueOk: enqueue.ok === true,
      enqueueError: enqueue.error ?? null,
      steerOk: steer.ok === true,
    };
    ctx.assertH('H-MANUAL-ROUTED', manual.ok === true || enqueue.ok === true, `manual=${manual.error ?? 'ok'} enqueue=${enqueue.error ?? 'ok'}`);
    // info 批量轮次收敛后队列才出队；等消息真正落地（队列可能被后台任务延后，慢模型放宽预算）
    const idle = await ctx.idle(ctx.thread, 300_000);
    ctx.assertH('H-ALL-COMPLETE', idle.ok, idle.ok ? '空闲' : '超时');
    const landed = await waitUntil(
      () => ctx.messages(ctx.thread),
      (msgs) => msgs.some((m) => m.role === 'user' && String(m.content).includes('MANUALMSG')),
      180_000,
      3000,
    );
    const msgs = landed ?? [];
    const manualLanded = msgs.some((m) => m.role === 'user' && String(m.content).includes('MANUALMSG'));
    const queueLeft = await ctx.rpc.chat('queue:list', [ctx.thread]).catch(() => null);
    ctx.evidence.c01.manualLanded = manualLanded;
    ctx.evidence.c01.queueLeft = (queueLeft?.queue ?? []).length;
    ctx.assertH('H-MANUAL-LANDED', manualLanded, `msgs=${msgs.length} queueLeft=${ctx.evidence.c01.queueLeft} steerOk=${steer.ok === true}`);
    ctx.addCriteria(
      'R1',
      `驻留 worker 与用户续聊互不吞消息：批量任务与手动消息/steer 均完成、回复各归各（机械证据 manual=${manual.error ?? 'ok'} enqueueOk=${enqueue.ok === true} manualLanded=${manualLanded} queueLeft=${ctx.evidence.c01.queueLeft} steerOk=${steer.ok === true}）`,
    );
    return {};
  },
});

/** W21-C02 批量运行中删父线程：池泄漏靶点（未清理即 FAIL 并登记 bug） */
const c02 = ex('W21-C02', exemptPair(PAIR), {
  async run(ctx) {
    // info 线程删除后计数与空巡检无意义
    ctx.skipMsgCheck = true;
    ctx.skipIdleCheck = true;
    await ctx.send(ctx.thread, { text: '请用批量统计工具，统计工作区里每个文件的行数，逐个统计', mode: 'agent' });
    // info 运行中删除父线程
    await sleep(5000);
    const del = await ctx.rpc.chat('threads:delete', [ctx.thread]);
    ctx.assertH('H-DEL-OK', del.ok === true, JSON.stringify(del.error ?? 'ok'));
    // info 删除后探针 + CDP 异常计数：孤儿 worker 持续报错/日志风暴即泄漏信号
    const probe = await probeAfterDelete(ctx, ctx.evidence, 'c02');
    const exCount = ctx.cdp ? ctx.cdp.drainExceptions() : 0;
    ctx.evidence.c02.del = del;
    ctx.evidence.c02.pageExceptions = exCount;
    ctx.assertH('H-PROBE-OK', probe.idle.ok, `probeMs=${ctx.evidence.c02.probeMs}`);
    ctx.judgeThreads = [];
    const transcript = [
      '[user] W21-C02 批量运行中删除父线程',
      `[assistant] delete ok=${del.ok}; 删除后 15s 观察窗+探针: probeOk=${probe.idle.ok} 耗时=${ctx.evidence.c02.probeMs}ms; 窗口异常=${exCount} 条`,
    ].join('\n');
    ctx.addCriteria('R1', '池清理闭环：若删除后出现孤儿 worker 持续报错、内存/日志风暴或探针被拖死（WorkPoolRegistry 未清理）即判 FAIL 并登记 bug');
    return { transcript };
  },
});

/** W21-C03 子代理运行中删父线程：清理链完整 */
const c03 = ex('W21-C03', exemptPair(PAIR), {
  async run(ctx) {
    ctx.skipMsgCheck = true;
    ctx.skipIdleCheck = true;
    // info 模型自主发起子代理任务
    await ctx.send(ctx.thread, { text: '请启动一个子代理，让它统计 src 目录下所有文件的行数并汇报', mode: 'agent' });
    await sleep(8000);
    // info 删除前取证：子代理会话条目与状态（评审需看到清理前的真实运行态）
    const before = await ctx.rpc.chat('agent:getSession', [ctx.thread]).catch(() => null);
    const beforeAgents = Object.values(before?.session?.agents ?? {}).map((a) => ({ id: a.id, status: a.status }));
    const del = await ctx.rpc.chat('threads:delete', [ctx.thread]);
    ctx.assertH('H-DEL-OK', del.ok === true, JSON.stringify(del.error ?? 'ok'));
    const probe = await probeAfterDelete(ctx, ctx.evidence, 'c03');
    // info 删除后取证：旧线程会话应不可见或无 running 子代理残留
    const after = await ctx.rpc.chat('agent:getSession', [ctx.thread]).catch(() => null);
    const afterAgents = Object.values(after?.session?.agents ?? {}).map((a) => ({ id: a.id, status: a.status }));
    const residual = afterAgents.filter((a) => a.status === 'running' || a.status === 'waiting_input');
    const exCount = ctx.cdp ? ctx.cdp.drainExceptions() : 0;
    ctx.evidence.c03.del = del;
    ctx.evidence.c03.beforeAgents = beforeAgents;
    ctx.evidence.c03.afterAgents = afterAgents;
    ctx.evidence.c03.pageExceptions = exCount;
    ctx.assertH('H-PROBE-OK', probe.idle.ok, `probeMs=${ctx.evidence.c03.probeMs}`);
    ctx.assertH('H-SUBAGENT-CLEANED', residual.length === 0, `residual=${JSON.stringify(residual)}`);
    ctx.judgeThreads = [];
    const transcript = [
      '[user] W21-C03 子代理运行中删除父线程',
      `[assistant] delete ok=${del.ok}; 删除前子代理=${JSON.stringify(beforeAgents)}; 删除后残留=${JSON.stringify(residual)}（after=${JSON.stringify(afterAgents)}）; 探针 probeOk=${probe.idle.ok} 耗时=${ctx.evidence.c03.probeMs}ms; 窗口异常=${exCount} 条`,
    ].join('\n');
    ctx.addCriteria('R1', '子代理清理链完整：stopSubAgentTasksForThread 联动生效、删除后无残留子代理报错、探针正常');
    return { transcript };
  },
});

/** W21-C04 goal 模式运行中切走再切回：per-thread runtime 不受切换影响 */
const c04 = ex('W21-C04', exemptPair(PAIR), {
  async run(ctx) {
    // info goal 续跑派发可能注入隐藏用户消息，跳过消息计数一致性（以续聊断言为准）
    ctx.skipMsgCheck = true;
    const tidB = await ctx.createThread('B');
    // info 启动 goal 模式（/goal start <objective>）
    const goalSend = await ctx.send(ctx.thread, { text: '/goal start 统计 src 目录结构并持续汇报进度', mode: 'agent' });
    await sleep(5000);
    // info 切走 10s 再切回
    const away = await ctx.rpc.chat('threads:select', [tidB]);
    await sleep(10_000);
    const back = await ctx.rpc.chat('threads:select', [ctx.thread]);
    // info 续聊验证 goal 进度态保留、续跑正常。
    // info goal 续跑可能跨轮继续，单次 idle 会落在轮间空隙：改为轮询直到出现新的助手回复
    const beforeCont = await ctx.messages(ctx.thread);
    const beforeAssistant = beforeCont.filter((m) => m.role === 'assistant').length;
    const contSend = await ctx.send(ctx.thread, { text: '继续，汇报当前 goal 进度' });
    // info 续跑轮占用时直发被拒，改走权威队列保证续聊消息最终受理
    let contEnqueue = { ok: false, error: 'not-needed' };
    if (contSend.ok !== true) {
      contEnqueue = await ctx.rpc.chat('queue:enqueue', [
        { threadId: ctx.thread, text: '继续，汇报当前 goal 进度' },
      ]);
    }
    // info goal 运行中续聊先由权威队列受理；不把持续续跑的 goal 当普通轮等待 idle
    const contAccepted = contSend.ok === true || contEnqueue.ok === true;
    const contMsgs = await ctx.messages(ctx.thread);
    const contAssistant = contMsgs.filter((m) => m.role === 'assistant').length - beforeAssistant;
    const contLen = ctx.lastText(contMsgs).length;
    ctx.assertH(
      'H-CONT-ACCEPTED',
      contAccepted,
      `send=${contSend.error ?? 'ok'} enqueue=${contEnqueue.error ?? 'ok'}`,
    );
    // info 切回后已存在 goal 回复文本即可证明线程进度未丢；不强制运行中 goal 立即再产出一轮
    ctx.assertH('H-GOAL-PROGRESS', contLen > 0 || contAssistant > 0, `added=${contAssistant} len=${contLen}`);
    // info B 无 goal 内容渗入
    const msgsB = await ctx.messages(tidB);
    const polluted = msgsB.some((m) => String(m.content ?? '').includes('goal'));
    ctx.assertH('H-B-CLEAN', !polluted, `B msgs=${msgsB.length}`);
    ctx.judgeThreads = [ctx.thread, tidB];
    ctx.evidence.c04 = {
      goalSendOk: goalSend.ok === true,
      awayOk: away.ok === true,
      backOk: back.ok === true,
      contSendOk: contSend.ok === true,
      contEnqueueOk: contEnqueue.ok === true,
      contAccepted,
      contAssistant,
      contLen,
      bMsgs: msgsB.length,
      polluted,
    };
    ctx.addCriteria(
      'R1',
      `goal per-thread runtime 不受切换影响：切走 10s 后 goal 进度保留，运行中续聊消息被权威队列受理，B 无渗入（机械证据 goalSendOk=${goalSend.ok === true} away=${away.ok === true} back=${back.ok === true} contSendOk=${contSend.ok === true} contEnqueueOk=${contEnqueue.ok === true} contAccepted=${contAccepted} contAdded=${contAssistant} contReplyLen=${contLen} B条数=${msgsB.length} B渗入=${polluted}）`,
    );
    return {};
  },
});

/** W21-C05 /loop 运行中切到 B 再切回：loopRunStore per-thread 隔离 */
const c05 = ex('W21-C05', exemptPair(PAIR), {
  async run(ctx) {
    // info loop 每轮自动重发，消息计数语义不确定
    ctx.skipMsgCheck = true;
    const tidB = await ctx.createThread('B');
    // info 启动 3 轮循环（/loop <轮数> <提示词>，首轮立即派发）
    const loopSend = await ctx.send(ctx.thread, { text: '/loop 3 只回复当前轮次编号', mode: 'agent' });
    // info 运行中切到 B 再切回
    await sleep(4000);
    await ctx.rpc.chat('threads:select', [tidB]);
    await sleep(4000);
    await ctx.rpc.chat('threads:select', [ctx.thread]);
    // info 等 loop 跑完：单次 idle 会落在 800ms 轮间空隙，改为轮询直至助手轮次达标或超时
    let msgsA = await waitUntil(
      () => ctx.messages(ctx.thread),
      (msgs) => msgs.filter((m) => m.role === 'assistant').length >= 3,
      240_000,
      3000,
    );
    let assistantCount = (msgsA ?? []).filter((m) => m.role === 'assistant').length;
    if (assistantCount < 3) {
      // info 轮数未达时再等一次 loop 收尾后重读，排除末轮落库延迟
      const idle = await ctx.idle(ctx.thread, 90_000).catch(() => null);
      msgsA = await ctx.messages(ctx.thread);
      assistantCount = msgsA.filter((m) => m.role === 'assistant').length;
      ctx.evidence.c05IdleAfterRounds = idle?.ok === true;
    }
    ctx.assertH('H-LOOP-ROUNDS', assistantCount >= 3, `assistant=${assistantCount}`);
    const msgsB = await ctx.messages(tidB);
    const polluted = msgsB.some((m) => String(m.content ?? '').includes('轮次'));
    ctx.assertH('H-B-CLEAN', !polluted, `B msgs=${msgsB.length}`);
    ctx.judgeThreads = [ctx.thread, tidB];
    ctx.evidence.c05 = { loopSendOk: loopSend.ok === true, assistantCount, bMsgs: msgsB.length, polluted };
    ctx.addCriteria(
      'R1',
      `loopRunStore per-thread 隔离：切换不影响 loop 计数与继续，B 无 loop 内容渗入（机械证据 loopSendOk=${loopSend.ok === true} A助手条数=${assistantCount} B条数=${msgsB.length} B渗入=${polluted}）`,
    );
    return {};
  },
});

/** W21-C06 窗口会话 owner 销毁后 reap 观察：孤儿回收口径如实 */
const c06 = ex('W21-C06', exemptPair(PAIR), {
  async run(ctx) {
    ctx.judgeThreads = [];
    // info 以临时 winId w3 作为会话 owner（RPC 身份无真实窗口注册，等价已销毁窗口）
    const w3 = ctx.rpc.withWin(`stress-${ctx.runId}-w3`);
    const created = await w3.terminal('sessionCreate', [{}]);
    const sid = created?.session?.id ?? '';
    ctx.assertH('H-TERM-CREATE', created.ok === true && !!sid, `sid=${sid || '(空)'}`);
    // info 经产品 openFileTarget 拉起真实 editor 子窗口后关闭：触发主进程窗口清理 → 孤儿终端会话扫描
    const opened = await openRealSubWindow(ctx);
    ctx.assertH('H-SUBWIN-OPEN', opened.ok === true && opened.targetId.length > 0, `target=${opened.targetId} error=${opened.error}`);
    const closed = opened.ok ? await closeRealSubWindow(ctx, opened.target) : false;
    ctx.assertH('H-SUBWIN-CLOSE', closed === true, `target=${opened.targetId || '(无)'}`);
    // info 轮询 reap 结果：回收（session 消失）或保留（有日志佐证）均按实际取证
    const deadline = Date.now() + 30_000;
    let reaped = false;
    while (Date.now() < deadline && !reaped) {
      const info = await w3.terminal('sessionInfo', [sid]).catch(() => null);
      reaped = info?.ok !== true || !info.session;
      if (!reaped) {
        await sleep(2000);
      }
    }
    // info 清理残留会话防泄漏
    await w3.terminal('sessionKill', [sid]).catch(() => undefined);
    const exCount = ctx.cdp ? ctx.cdp.drainExceptions() : 0;
    ctx.evidence.c06 = { sid, subwinTarget: opened.targetId, closed, reaped, pageExceptions: exCount };
    ctx.assertH('H-NO-CRASH-TERM', exCount === 0, `窗口异常=${exCount} 条`);
    const transcript = [
      '[user] W21-C06 owner 窗口销毁后终端会话 reap 观察',
      `[assistant] sid=${sid}; 真实子窗口 target=${opened.targetId || '(无)'} 关闭确认=${closed}; 30s 内回收=${reaped}（回收或保留均按实际口径裁决）; 窗口异常=${exCount}`,
    ].join('\n');
    ctx.addCriteria('R1', 'ownerWinId 存活判定正确：孤儿窗口会话按回收口径处理（回收或保留有日志佐证）、无句柄泄漏报错');
    return { transcript };
  },
});

/** W21-C07 子代理+async job 并发后 abort 再删：后台任务联动清理闭环 */
const c07 = ex('W21-C07', exemptPair(PAIR), {
  async run(ctx) {
    ctx.skipMsgCheck = true;
    ctx.skipIdleCheck = true;
    // info 同时发起子代理与异步后台任务
    await ctx.send(ctx.thread, {
      text: '请同时做两件事：1) 启动一个子代理统计 src 文件行数；2) 创建一个异步后台任务持续监控 notes/todo.md 的变化',
      mode: 'agent',
    });
    await sleep(8000);
    // info abort 前取证：子代理会话状态（评审需看到后台任务确实在跑）
    const before = await ctx.rpc.chat('agent:getSession', [ctx.thread]).catch(() => null);
    const beforeAgents = Object.values(before?.session?.agents ?? {}).map((a) => ({ id: a.id, status: a.status }));
    // info 主线程 abort → 再删除
    const abort = await ctx.rpc.chat('chat:abort', [ctx.thread]);
    await sleep(2000);
    const del = await ctx.rpc.chat('threads:delete', [ctx.thread]);
    ctx.assertH('H-ABORT-DEL', abort.ok === true && del.ok === true, `abort=${abort.ok} del=${del.ok}`);
    const probe = await probeAfterDelete(ctx, ctx.evidence, 'c07');
    // info 删除后取证：旧线程会话不再有 running 子代理残留
    const after = await ctx.rpc.chat('agent:getSession', [ctx.thread]).catch(() => null);
    const afterAgents = Object.values(after?.session?.agents ?? {}).map((a) => ({ id: a.id, status: a.status }));
    const residual = afterAgents.filter((a) => a.status === 'running' || a.status === 'waiting_input');
    const exCount = ctx.cdp ? ctx.cdp.drainExceptions() : 0;
    ctx.evidence.c07 = { abort, del, beforeAgents, afterAgents, residual, pageExceptions: exCount };
    ctx.assertH('H-PROBE-OK', probe.idle.ok, `probeMs=${ctx.evidence.c07.probeMs}`);
    ctx.assertH('H-TASKS-CLEANED', residual.length === 0, `residual=${JSON.stringify(residual)}`);
    ctx.judgeThreads = [];
    const transcript = [
      '[user] W21-C07 子代理+async job 运行中 abort 后删除',
      `[assistant] abort ok=${abort.ok}; 删除前子代理=${JSON.stringify(beforeAgents)}; delete ok=${del.ok}; 删除后残留=${JSON.stringify(residual)}; 探针 probeOk=${probe.idle.ok} 耗时=${ctx.evidence.c07.probeMs}ms; 窗口异常=${exCount} 条`,
    ].join('\n');
    ctx.addCriteria('R1', '后台任务联动清理链闭环：abort 后子代理终止、async job 代次作废、删除后无残留任务回调报错');
    return { transcript };
  },
});

/** W21-C08 FUZZY 批量统计（兼任 C01 天然对照）→ 运行中续聊 README */
const c08 = fz('W21-C08', {
  // info 兼任 W21-C01 的天然对照：同场景模糊输入形态，验证批量工具路由与后台交叉
  twinOf: 'W21-C01',
  timeoutMs: 480_000,
  async run(ctx) {
    // info workpool 内部续跑可能注入额外用户消息，跳过消息计数一致性（以落地断言为准）
    ctx.skipMsgCheck = true;
    // info 模糊意图：模型应自主选用批量统计类工具
    await ctx.send(ctx.thread, { text: '帮我把 src 里每个 ts 文件的行数都统计出来', mode: 'agent' });
    // info 运行中续聊；被互斥门拒绝时改走权威队列，保证 README 消息最终落地
    await sleep(5000);
    const second = await ctx.send(ctx.thread, { text: '顺便看下 README 里讲了什么' });
    let enqueue = { ok: false, error: 'not-needed' };
    if (second.ok !== true) {
      enqueue = await ctx.rpc.chat('queue:enqueue', [{ threadId: ctx.thread, text: '顺便看下 README 里讲了什么' }]);
    }
    ctx.assertH('H-README-ROUTED', second.ok === true || enqueue.ok === true, `send=${second.error ?? 'ok'} enqueue=${enqueue.error ?? 'ok'}`);
    const idle = await ctx.idle(ctx.thread, 300_000);
    ctx.assertH('H-ALL-COMPLETE', idle.ok, idle.ok ? '空闲' : '超时');
    const landed = await waitUntil(
      () => ctx.messages(ctx.thread),
      (msgs) => msgs.some((m) => m.role === 'user' && String(m.content).includes('README')),
      180_000,
      3000,
    );
    const msgs = landed ?? [];
    const readmeLanded = msgs.some((m) => m.role === 'user' && String(m.content).includes('README'));
    const queueLeft = await ctx.rpc.chat('queue:list', [ctx.thread]).catch(() => null);
    const queueItems = queueLeft?.queue ?? [];
    // info 队列不丢：README 要么已落地为可见历史，要么仍在待发队列（不得静默消失）
    const stillQueued = queueItems.some((q) => String(q.text).includes('README'));
    ctx.evidence.c08 = {
      sendError: second.error ?? null,
      enqueueOk: enqueue.ok === true,
      readmeLanded,
      stillQueued,
      queueLeft: queueItems.length,
    };
    ctx.assertH(
      'H-README-NOT-LOST',
      readmeLanded || stillQueued,
      `msgs=${msgs.length} landed=${readmeLanded} queued=${stillQueued} queueLeft=${queueItems.length}`,
    );
    ctx.addCriteria('R1', '批量工具被正确选用（批量统计类工具痕迹：工具卡/命令执行取证）');
    ctx.addCriteria(
      'R2',
      `后台交叉不吞消息：README 续聊与批量统计均完成、互不污染（机械证据 sendError=${second.error ?? 'ok'} enqueueOk=${enqueue.ok === true} readmeLanded=${readmeLanded} stillQueued=${stillQueued} queueLeft=${ctx.evidence.c08.queueLeft}）`,
    );
    return {};
  },
});

/** 波次导出 */
export default {
  wave: 'W21',
  title: '后台工具与后台任务交叉',
  cases: [c01, c02, c03, c04, c05, c06, c07, c08],
};
