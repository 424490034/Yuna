/**
 * W20 跨线程语义与并发信号量（下）：用量归因、cfg 进程级口径、流式门控、信号量、联动清理、运行态查询
 * 与 w20-cross-thread.mjs 同 wave 聚合（W20 共 12 用例）
 */
import path from 'node:path';
import { ex, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 豁免理由：并发编排/窗口隔离场景驱动无自然模糊对照形态 */
const PAIR = '并发编排/窗口隔离/故障注入/持久化边界场景驱动无自然模糊对照形态';

/** 读取会话快照里的 agent 状态（单 agent 场景取首个 agents 条目） */
function sessionStatus(resp) {
  const agents = resp?.session?.agents;
  if (agents && typeof agents === 'object') {
    const first = Object.values(agents)[0];
    return first?.status ?? null;
  }
  return resp?.session?.status ?? null;
}

/** 轮询直至指定线程进入运行态（超时返回 null） */
async function waitRunning(ctx, tid, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const resp = await ctx.rpc.chat('agent:getSession', [tid]).catch(() => null);
    const status = sessionStatus(resp);
    if (status === 'running' || status === 'waiting_input') {
      return status;
    }
    await sleep(1000);
  }
  return null;
}

/** W20-C07 并发长任务用量归因：usageStats:threadMetrics 各归各 */
const c07 = ex('W20-C07', exemptPair(PAIR), {
  timeoutMs: 900_000,
  async run(ctx) {
    // info 用量数据源需显式开启，否则 threadMetrics 恒为零
    const before = await ctx.rpc.settings('get', {}).catch(() => null);
    const origUsage = before?.settings?.usageStats;
    const dataDir = path.join(ctx.seed.root, '.yuna-usage-w20');
    const enable = await ctx.rpc.settings('set', {
      settings: { usageStats: { enabled: true, dataDir } },
    });
    ctx.assertH('H-USAGE-ENABLED', enable.ok === true, JSON.stringify(enable.error ?? 'ok'));
    try {
      const tidB = await ctx.createThread('B');
      // info A/B 双线程并发各跑一个短任务至完成（本用例只核对 usage 归因，不需要长文体量）
      const [rA, rB] = await Promise.all([
        ctx.sendAndWait(ctx.thread, { text: '用约三百字介绍成本归因', mode: 'agent' }, { timeoutMs: 420_000 }),
        ctx.sendAndWait(tidB, { text: '用约三百字介绍用量统计', mode: 'agent' }, { timeoutMs: 420_000 }),
      ]);
      ctx.assertH('H-BOTH-DONE', rA.idle.ok && rB.idle.ok, `A=${rA.idle.ok} B=${rB.idle.ok}`);
      // info 各线程 usage 快照
      const [mA, mB] = await Promise.all([
        ctx.rpc.chat('usageStats:threadMetrics', [ctx.thread]),
        ctx.rpc.chat('usageStats:threadMetrics', [tidB]),
      ]);
      ctx.evidence.c07 = { mA, mB };
      ctx.assertH('H-METRICS-OK', mA.ok === true && mB.ok === true, `A.ok=${mA.ok} B.ok=${mB.ok}`);
      // info 两线程各有一份独立 metrics（数值一致性交评审比对转录）
      ctx.assertH(
        'H-METRICS-SEPARATE',
        mA.metrics !== undefined && mB.metrics !== undefined,
        `A=${JSON.stringify(mA.metrics)?.slice(0, 120)} B=${JSON.stringify(mB.metrics)?.slice(0, 120)}`,
      );
      ctx.judgeThreads = [ctx.thread, tidB];
      ctx.addCriteria('R1', '成本归因无交叉：两线程 usage 各归各、与各自末轮 usage 一致');
      return {};
    } finally {
      // info 恢复用量统计设置，避免污染后续用例
      await ctx.rpc.settings('set', {
        settings: { usageStats: origUsage ?? { enabled: false, dataDir: '' } },
      }).catch(() => undefined);
    }
  },
});

/** W20-C08 cfg 审批进程级口径取证：跨线程可见性与应答 */
const c08 = ex('W20-C08', exemptPair(PAIR), {
  async run(ctx) {
    const tidB = await ctx.createThread('B');
    // info 尝试触发 cfg 写入审批（模型发起 cfg:// 配置修改）
    await ctx.send(ctx.thread, { text: '请通过 cfg://settings 把 agent 换行风格设为 LF，需要写配置', mode: 'agent' });
    // info 轮询进程级 cfg 等待器（cfg:pendingApprovals 为进程级非线程级）
    const deadline = Date.now() + 60_000;
    let cfgItems = [];
    while (Date.now() < deadline && cfgItems.length === 0) {
      const resp = await ctx.rpc.chat('cfg:pendingApprovals', []).catch(() => null);
      cfgItems = resp?.items ?? [];
      if (cfgItems.length === 0) {
        await sleep(1500);
      }
    }
    ctx.evidence.c08 = { cfgCount: cfgItems.length };
    // info 切 B 查该进程级等待器（进程级：任意窗口查询结果一致）
    await ctx.rpc.chat('threads:select', [tidB]);
    const fromB = await ctx.rpc.chat('cfg:pendingApprovals', []).catch(() => null);
    ctx.evidence.c08.fromBCount = (fromB?.items ?? []).length;
    // info 应答（deny 保守策略）后观察 A 恢复
    if (cfgItems.length > 0) {
      const respond = await ctx.rpc.chat('agent:cfgApprovalRespond', [
        { approvalId: cfgItems[0].approvalId, decision: 'deny' },
      ]);
      ctx.evidence.c08.respond = respond;
    }
    const idle = await ctx.idle(ctx.thread, 120_000);
    ctx.evidence.c08.aIdle = idle.ok;
    ctx.judgeThreads = [ctx.thread, tidB];
    ctx.addCriteria('R1', 'cfg 审批的进程级口径如实：跨线程/跨窗口可见性一致，应答后原线程恢复（未触发时按转录实际取证）');
    return {};
  },
});

/** W20-C09 流式中高频切线程：token 无一落入 B 时间线 */
const c09 = ex('W20-C09', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    const tidB = await ctx.createThread('B');
    // info A 流式启动
    await ctx.send(ctx.thread, { text: '写一篇九百字的长文介绍流式门控，文中多处提及流式门控', mode: 'agent' });
    await sleep(1500);
    // info 高频 select 切换 A↔B ×5（间隔 <1s）
    for (let i = 0; i < 5; i += 1) {
      await ctx.rpc.chat('threads:select', [tidB]);
      await sleep(400);
      await ctx.rpc.chat('threads:select', [ctx.thread]);
      await sleep(400);
    }
    // info A 流续上直至完成（长文生成留足等待窗口）
    const idle = await ctx.idle(ctx.thread, 420_000);
    ctx.assertH('H-A-COMPLETE', idle.ok, idle.ok ? '空闲' : '超时');
    // info B 时间线无 A 的流式 token
    const msgsB = await ctx.messages(tidB);
    const polluted = msgsB.some((m) => String(m.content ?? '').includes('流式门控'));
    ctx.assertH('H-NO-STREAM-LEAK', !polluted && msgsB.length === 0, `B msgs=${msgsB.length}`);
    // info A 的流内容完整（末条助手消息非空且提及主题）
    const msgsA = await ctx.messages(ctx.thread);
    const lastA = [...msgsA].reverse().find((m) => m.role === 'assistant');
    ctx.assertH('H-A-CONTENT', (ctx.lastText(msgsA) ?? '').length > 0, `lastLen=${(ctx.lastText(msgsA) ?? '').length}`);
    ctx.evidence.c09 = { lastStatus: lastA?.status ?? null, bMsgs: msgsB.length };
    ctx.addCriteria('R1', 'threadId+streamNonce 双门控有效：高频切换下 A 流式 token 无一落入 B 时间线，A 流续上无重复无丢块');
    return {};
  },
});

/** W20-C10 provider 全局信号量：并发上限 1 下三线程串行放行 */
const c10 = ex('W20-C10', exemptPair(PAIR), {
  // info 三线程串行放行，慢模型下单篇也需较长预算
  timeoutMs: 1_500_000,
  async run(ctx) {
    // info 读取当前 agent 设置并记录原值以便恢复
    const before = await ctx.rpc.settings('get', {});
    const prevMax = before?.settings?.agent?.providerMaxConcurrency ?? 4;
    const tidB = await ctx.createThread('B');
    const tidC = await ctx.createThread('C');
    try {
      // info 设置并发上限为 1（settings 域 agent 子对象合并写）
      const setResp = await ctx.rpc.settings('set', { settings: { agent: { providerMaxConcurrency: 1 } } });
      ctx.assertH('H-SET-CONCURRENCY', setResp.ok === true, JSON.stringify(setResp.error ?? 'ok'));
      // info 三线程同时发 agent 长任务，记录各自起止时间
      const marks = [];
      /** 单线程发送并记录完成时刻 */
      const runOne = async (tid) => {
        const startedAt = Date.now();
        await ctx.send(tid, { text: '用约三百字介绍并发信号量', mode: 'agent' });
        // info 串行排队下末位等待时间长，放宽到 600s
        const idle = await ctx.idle(tid, 600_000);
        marks.push({ tid, startedAt, endedAt: Date.now(), ok: idle.ok });
        return idle;
      };
      const idles = await Promise.all([runOne(ctx.thread), runOne(tidB), runOne(tidC)]);
      ctx.assertH('H-ALL-DONE', idles.every((x) => x.ok), JSON.stringify(marks.map((m) => m.ok)));
      // info 全局串行取证：完成时刻两两不同且呈阶梯分布（信号量排队的外在形态，深度裁决交评审）
      const ended = [...marks].map((m) => m.endedAt).sort((a, b) => a - b);
      const distinctEnds = new Set(ended).size;
      ctx.evidence.c10 = { marks, distinctEnds };
      ctx.judgeThreads = [ctx.thread, tidB, tidC];
    } finally {
      // info 恢复原并发设置
      await ctx.rpc.settings('set', { settings: { agent: { providerMaxConcurrency: prevMax } } }).catch(() => undefined);
    }
    ctx.addCriteria('R1', '信号量排队无饥饿无死锁：三线程全部完成无报错、全局呈串行放行（完成时间不重叠或按序，依据时间戳取证）');
    return {};
  },
});

/** W20-C11 删线程联动清理不越界：B 的队列与会话完好可恢复 */
const c11 = ex('W20-C11', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info A 删除后计数无意义
    ctx.skipMsgCheck = true;
    const tidB = await ctx.createThread('B');
    // info B 占线并入队一项（离屏草稿为渲染层概念，RPC 侧降级为队列+会话双口径）
    await ctx.send(tidB, { text: '写一篇六百字的长文介绍联动清理' });
    await ctx.rpc.chat('queue:enqueue', [{ threadId: tidB, text: 'B 队列项-DRAFTPROXY' }]);
    // info A 流式中删除
    await ctx.send(ctx.thread, { text: '写一篇六百字的长文介绍删除联动' });
    await sleep(1500);
    const del = await ctx.rpc.chat('threads:delete', [ctx.thread]);
    ctx.assertH('H-DEL-OK', del.ok === true, JSON.stringify(del.error ?? 'ok'));
    // info B 队列完好
    const qB = await ctx.rpc.chat('queue:list', [tidB]);
    const bQueueIntact = (qB.queue ?? []).some((q) => String(q.text).includes('DRAFTPROXY'));
    ctx.assertH('H-B-QUEUE-INTACT', bQueueIntact, `B queue=${JSON.stringify((qB.queue ?? []).map((q) => q.text))}`);
    // info B 可继续消化至完成（长文 + 队列项，provider 超时下放宽到 10 分钟）
    const idleB = await ctx.idle(tidB, 600_000);
    ctx.assertH('H-B-RECOVER', idleB.ok, idleB.ok ? '空闲' : '超时');
    ctx.evidence.c11 = { del, bQueue: (qB.queue ?? []).length };
    ctx.judgeThreads = [tidB];
    ctx.addCriteria('R1', '删除联动清理不越界：A 删除后 B 的队列完好、B 会话可继续消化恢复');
    return {};
  },
});

/** W20-C12 运行态查询按线程正确：B 处查 A=true、B=false */
const c12 = ex('W20-C12', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    const tidB = await ctx.createThread('B');
    // info A 启动长文，等待确认进入运行态后再查询
    await ctx.send(ctx.thread, { text: '写一篇六百字的长文介绍运行态查询', mode: 'agent' });
    await waitRunning(ctx, ctx.thread, 60_000);
    const [sessA, sessB] = await Promise.all([
      ctx.rpc.chat('agent:getSession', [ctx.thread]),
      ctx.rpc.chat('agent:getSession', [tidB]),
    ]);
    const statusA = sessionStatus(sessA);
    const statusB = sessionStatus(sessB);
    const runningA = statusA === 'running' || statusA === 'waiting_input';
    const runningB = statusB === 'running' || statusB === 'waiting_input';
    ctx.evidence.c12 = { aStatus: statusA, bStatus: statusB, runningA, runningB };
    ctx.assertH('H-A-RUNNING', runningA, `A status=${statusA ?? 'null'}`);
    ctx.assertH('H-B-IDLE', !runningB, `B status=${statusB ?? 'null'}`);
    // info 等 A 完成后复查 A 已离开运行态
    const idle = await ctx.idle(ctx.thread, 420_000);
    const sessAAfter = await ctx.rpc.chat('agent:getSession', [ctx.thread]).catch(() => null);
    const statusAfter = sessionStatus(sessAAfter);
    ctx.assertH(
      'H-A-FALSE-AFTER',
      idle.ok && statusAfter !== 'running' && statusAfter !== 'waiting_input',
      `A status=${statusAfter ?? 'null'}`,
    );
    ctx.evidence.c12.aStatusAfter = statusAfter;
    ctx.evidence.c12.aIdleAfter = idle.ok;
    ctx.addCriteria('R1', '运行态查询按线程正确：A 运行中为 true、B 为 false，与实际状态一致');
    return {};
  },
});

/** 波次导出（C01-C06 见 w20-cross-thread.mjs，同 wave 聚合） */
export default {
  wave: 'W20',
  title: '跨线程语义与并发信号量',
  cases: [c07, c08, c09, c10, c11, c12],
};
