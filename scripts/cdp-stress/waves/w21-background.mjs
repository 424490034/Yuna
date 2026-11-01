/**
 * W21 后台工具与后台任务交叉：workpool/子代理/goal/loop/agent 终端
 * C02 为 WorkPoolRegistry.releaseOwner 缺口靶点；C08 兼任 C01 天然对照
 */
import { ex, fz, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';
import { openSubWindow, closeSubWindow } from '../lib/win.mjs';

/** 豁免理由：并发编排/窗口隔离场景驱动无自然模糊对照形态 */
const PAIR = '并发编排/窗口隔离/故障注入/持久化边界场景驱动无自然模糊对照形态';

/** 删除线程后探针：新线程发短消息验证内核未被日志风暴/孤儿任务拖死 */
async function probeAfterDelete(ctx, evidence, key) {
  await sleep(15_000);
  const t0 = Date.now();
  const tid = await ctx.createThread('PROBE');
  const r = await ctx.sendAndWait(tid, { text: '只回复 OK 两字' }, { timeoutMs: 60_000 });
  evidence[key] = { probeOk: r.idle.ok && r.sendResp.ok === true, probeMs: Date.now() - t0 };
  return r;
}

/** W21-C01 批量任务运行中同线程手动 send + steer：互不吞消息 */
const c01 = ex('W21-C01', exemptPair(PAIR), {
  async run(ctx) {
    // info workpool 内部续跑可能注入额外用户消息，跳过消息计数一致性（以落地断言为准）
    ctx.skipMsgCheck = true;
    // info 批量统计类提示触发 workpool 驻留 worker（模型自主发起批量统计工具）
    await ctx.send(ctx.thread, { text: '请用批量统计工具，统计工作区里每个文件的行数，逐个统计并汇报', mode: 'agent' });
    // info 运行中短暂等待后注入手动消息与 steer
    await sleep(5000);
    const manual = await ctx.send(ctx.thread, { text: '手动插入消息-MANUALMSG-只回复收到' });
    // info chat-in-flight 时降级入队，保证手动消息最终落地（注释降级理由：同线程直发被互斥门拒绝）
    if (manual.ok !== true && manual.error === 'chat-in-flight') {
      await ctx.rpc.chat('queue:enqueue', [{ threadId: ctx.thread, text: '手动插入消息-MANUALMSG-只回复收到' }]);
    }
    const steer = await ctx.rpc.chat('chat:steer', [ctx.thread, 'STEER-MARK 请在汇报中提一下这个词']);
    ctx.evidence.c01 = { manualOk: manual.ok === true, manualError: manual.error ?? null, steerOk: steer.ok === true };
    // info 批量与手动消息均完成
    const idle = await ctx.idle(ctx.thread, 240_000);
    ctx.assertH('H-ALL-COMPLETE', idle.ok, idle.ok ? '空闲' : '超时');
    const msgs = await ctx.messages(ctx.thread);
    const manualLanded = msgs.some((m) => m.role === 'user' && String(m.content).includes('MANUALMSG'));
    ctx.assertH('H-MANUAL-LANDED', manualLanded, `steerOk=${steer.ok === true}`);
    ctx.addCriteria('R1', '驻留 worker 与用户续聊互不吞消息：批量任务与手动消息/steer 均完成、回复各归各');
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
    const del = await ctx.rpc.chat('threads:delete', [ctx.thread]);
    ctx.assertH('H-DEL-OK', del.ok === true, JSON.stringify(del.error ?? 'ok'));
    const probe = await probeAfterDelete(ctx, ctx.evidence, 'c03');
    const exCount = ctx.cdp ? ctx.cdp.drainExceptions() : 0;
    ctx.evidence.c03.del = del;
    ctx.evidence.c03.pageExceptions = exCount;
    ctx.assertH('H-PROBE-OK', probe.idle.ok, `probeMs=${ctx.evidence.c03.probeMs}`);
    ctx.judgeThreads = [];
    const transcript = [
      '[user] W21-C03 子代理运行中删除父线程',
      `[assistant] delete ok=${del.ok}; 探针 probeOk=${probe.idle.ok} 耗时=${ctx.evidence.c03.probeMs}ms; 窗口异常=${exCount} 条`,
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
    await ctx.send(ctx.thread, { text: '/goal start 统计 src 目录结构并持续汇报进度', mode: 'agent' });
    await sleep(5000);
    // info 切走 10s 再切回
    await ctx.rpc.chat('threads:select', [tidB]);
    await sleep(10_000);
    await ctx.rpc.chat('threads:select', [ctx.thread]);
    // info 续聊验证 goal 进度态保留、续跑正常
    const cont = await ctx.sendAndWait(ctx.thread, { text: '继续，汇报当前 goal 进度' }, { timeoutMs: 180_000 });
    ctx.assertH('H-CONT-REPLY', cont.idle.ok && ctx.lastText(cont.messages).length > 0, `idle=${cont.idle.ok}`);
    // info B 无 goal 内容渗入
    const msgsB = await ctx.messages(tidB);
    const polluted = msgsB.some((m) => String(m.content ?? '').includes('goal'));
    ctx.assertH('H-B-CLEAN', !polluted, `B msgs=${msgsB.length}`);
    ctx.judgeThreads = [ctx.thread, tidB];
    ctx.addCriteria('R1', 'goal per-thread runtime 不受切换影响：切走 10s 后进度态保留、续跑正常、B 无渗入');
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
    await ctx.send(ctx.thread, { text: '/loop 3 只回复当前轮次编号', mode: 'agent' });
    // info 运行中切到 B 再切回
    await sleep(4000);
    await ctx.rpc.chat('threads:select', [tidB]);
    await sleep(4000);
    await ctx.rpc.chat('threads:select', [ctx.thread]);
    // info 等 loop 跑完
    const idle = await ctx.idle(ctx.thread, 240_000);
    ctx.assertH('H-LOOP-DONE', idle.ok, idle.ok ? '空闲' : '超时');
    // info A 有多轮回复、B 无 loop 内容渗入
    const msgsA = await ctx.messages(ctx.thread);
    const assistantCount = msgsA.filter((m) => m.role === 'assistant').length;
    ctx.assertH('H-LOOP-ROUNDS', assistantCount >= 3, `assistant=${assistantCount}`);
    const msgsB = await ctx.messages(tidB);
    const polluted = msgsB.some((m) => String(m.content ?? '').includes('轮次'));
    ctx.assertH('H-B-CLEAN', !polluted, `B msgs=${msgsB.length}`);
    ctx.judgeThreads = [ctx.thread, tidB];
    ctx.addCriteria('R1', 'loopRunStore per-thread 隔离：切换不影响 loop 计数与继续，B 无 loop 内容渗入');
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
    // info 拉起并关闭真实子窗口：触发主进程窗口清理 → reapOrphanTerminalSessions 扫描
    const targetId = await openSubWindow(ctx.cdp);
    await closeSubWindow(ctx.cdp, targetId);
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
    ctx.evidence.c06 = { sid, reaped, pageExceptions: exCount };
    ctx.assertH('H-NO-CRASH-TERM', exCount === 0, `窗口异常=${exCount} 条`);
    const transcript = [
      '[user] W21-C06 owner 窗口销毁后终端会话 reap 观察',
      `[assistant] sid=${sid}; 真实子窗口开关触发 reap 扫描; 30s 内回收=${reaped}（回收或保留均按实际口径裁决）; 窗口异常=${exCount}`,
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
    // info 主线程 abort → 再删除
    const abort = await ctx.rpc.chat('chat:abort', [ctx.thread]);
    await sleep(2000);
    const del = await ctx.rpc.chat('threads:delete', [ctx.thread]);
    ctx.assertH('H-ABORT-DEL', abort.ok === true && del.ok === true, `abort=${abort.ok} del=${del.ok}`);
    const probe = await probeAfterDelete(ctx, ctx.evidence, 'c07');
    const exCount = ctx.cdp ? ctx.cdp.drainExceptions() : 0;
    ctx.evidence.c07 = { abort, del, pageExceptions: exCount };
    ctx.assertH('H-PROBE-OK', probe.idle.ok, `probeMs=${ctx.evidence.c07.probeMs}`);
    ctx.judgeThreads = [];
    const transcript = [
      '[user] W21-C07 子代理+async job 运行中 abort 后删除',
      `[assistant] abort ok=${abort.ok}; delete ok=${del.ok}; 探针 probeOk=${probe.idle.ok} 耗时=${ctx.evidence.c07.probeMs}ms; 窗口异常=${exCount} 条`,
    ].join('\n');
    ctx.addCriteria('R1', '后台任务联动清理链闭环：abort 后子代理终止、async job 代次作废、删除后无残留任务回调报错');
    return { transcript };
  },
});

/** W21-C08 FUZZY 批量统计（兼任 C01 天然对照）→ 运行中续聊 README */
const c08 = fz('W21-C08', {
  // info 兼任 W21-C01 的天然对照：同场景模糊输入形态，验证批量工具路由与后台交叉
  twinOf: 'W21-C01',
  async run(ctx) {
    // info workpool 内部续跑可能注入额外用户消息，跳过消息计数一致性（以落地断言为准）
    ctx.skipMsgCheck = true;
    // info 模糊意图：模型应自主选用批量统计类工具
    await ctx.send(ctx.thread, { text: '帮我把 src 里每个 ts 文件的行数都统计出来', mode: 'agent' });
    // info 运行中续聊
    await sleep(5000);
    await ctx.send(ctx.thread, { text: '顺便看下 README 里讲了什么' });
    const idle = await ctx.idle(ctx.thread, 240_000);
    ctx.assertH('H-ALL-COMPLETE', idle.ok, idle.ok ? '空闲' : '超时');
    const msgs = await ctx.messages(ctx.thread);
    const readmeLanded = msgs.some((m) => m.role === 'user' && String(m.content).includes('README'));
    ctx.assertH('H-README-LANDED', readmeLanded, `msgs=${msgs.length}`);
    ctx.addCriteria('R1', '批量工具被正确选用（批量统计类工具痕迹：工具卡/命令执行取证）');
    ctx.addCriteria('R2', '后台交叉不吞消息：README 续聊与批量统计均完成、互不污染');
    return {};
  },
});

/** 波次导出 */
export default {
  wave: 'W21',
  title: '后台工具与后台任务交叉',
  cases: [c01, c02, c03, c04, c05, c06, c07, c08],
};
