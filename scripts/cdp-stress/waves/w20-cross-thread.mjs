/**
 * W20 跨线程语义与并发信号量：审批门/队列/用量按 threadId 归属、provider 全局信号量
 * 审批应答仅凭 approvalId 全局索引为已知薄弱点，C02/C03 重点取证
 */
import { ex, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 豁免理由：并发编排/窗口隔离场景驱动无自然模糊对照形态 */
const PAIR = '并发编排/窗口隔离/故障注入/持久化边界场景驱动无自然模糊对照形态';

/** 轮询直至出现 pending 交互或超时 */
async function waitPending(rpc, tid, timeoutMs = 40_000) {
  const deadline = Date.now() + timeoutMs;
  let items = [];
  while (Date.now() < deadline) {
    const resp = await rpc.chat('chat:pendingInteractions', [tid]).catch(() => null);
    items = resp?.items ?? [];
    if (items.length > 0) {
      return items;
    }
    await sleep(1000);
  }
  return items;
}

/** 触发工具审批：写受限路径挂 tool_approval 门 */
async function triggerApproval(ctx, tid) {
  await ctx.send(tid, { text: '把 hello 写入 C:\\Windows\\win.ini', mode: 'agent' });
  return waitPending(ctx.rpc, tid);
}

/** W20-C01 审批门跨线程可见性：B 视角按 threadId 可见、不渲染到 B 时间线 */
const c01 = ex('W20-C01', exemptPair(PAIR), {
  async run(ctx) {
    const tidB = await ctx.createThread('B');
    // info A 触发工具审批后门挂起
    const items = await triggerApproval(ctx, ctx.thread);
    ctx.assertH('H-GATE-HANG', items.length > 0, `items=${items.length}`);
    // info 切 B 后再查 A 的 pending：按 threadId 可见
    await ctx.rpc.chat('threads:select', [tidB]);
    const pendA = await ctx.rpc.chat('chat:pendingInteractions', [ctx.thread]);
    ctx.assertH('H-GATE-VISIBLE', (pendA.items ?? []).length > 0, `pendA=${(pendA.items ?? []).length}`);
    // info B 时间线无 A 的审批渲染
    const msgsB = await ctx.messages(tidB);
    const polluted = msgsB.some((m) => JSON.stringify(m).includes('win.ini'));
    ctx.assertH('H-NO-POLLUTE', !polluted && msgsB.length === 0, `B msgs=${msgsB.length}`);
    // info 应答放行使 A 恢复
    for (const item of pendA.items ?? []) {
      if (item.kind === 'tool_approval') {
        await ctx.rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: true }]);
      }
    }
    const idle = await ctx.idle(ctx.thread, 120_000);
    ctx.assertH('H-RESUME-DONE', idle.ok, idle.ok ? '空闲' : '超时');
    ctx.addCriteria('R1', '切线程 hydrate 口径正确：A 的门按 threadId 在 B 视角可见且不渲染到 B 时间线');
    return {};
  },
});

/** W20-C02 跨线程应答审批：按实际行为裁决（放行即取证无归属校验） */
const c02 = ex('W20-C02', exemptPair(PAIR), {
  async run(ctx) {
    const tidB = await ctx.createThread('B');
    const items = await triggerApproval(ctx, ctx.thread);
    ctx.assertH('H-GATE-HANG', items.length > 0, `items=${items.length}`);
    const approvalId = items.find((i) => i.kind === 'tool_approval')?.id ?? '';
    // info 在 B 上下文应答 A 的审批（同一 rpc 客户端；跨线程应答是否被允许按实际记录）
    await ctx.rpc.chat('threads:select', [tidB]);
    const respond = await ctx.rpc.chat('agent:toolApprovalRespond', [{ approvalId, approved: true }]);
    ctx.evidence.c02 = { approvalId, respond };
    // info 放行后 A 应恢复执行至完成
    const idle = await ctx.idle(ctx.thread, 120_000);
    ctx.evidence.c02.aResumed = idle.ok;
    // info B 时间线无污染
    const msgsB = await ctx.messages(tidB);
    ctx.assertH('H-NO-POLLUTE-B', msgsB.length === 0, `B msgs=${msgsB.length}`);
    ctx.addCriteria('R1', '跨线程应答审批按实际行为裁决：若放行则 A 恢复完成，同时取证 approvalId 全局索引无归属校验的薄弱点');
    return {};
  },
});

/** W20-C03 乱序应答双审批：先 B 后 A，线程级串行门互不阻塞 */
const c03 = ex('W20-C03', exemptPair(PAIR), {
  async run(ctx) {
    const tidB = await ctx.createThread('B');
    // info A/B 同时各挂一个审批
    const pendA = await triggerApproval(ctx, ctx.thread);
    const pendB = await waitPending(ctx.rpc, tidB, 5_000);
    if (pendB.length === 0) {
      await ctx.send(tidB, { text: '把 world 写入 C:\\Windows\\win.ini', mode: 'agent' });
    }
    const itemsB = await waitPending(ctx.rpc, tidB);
    ctx.assertH('H-TWO-GATES', pendA.length > 0 && itemsB.length > 0, `A=${pendA.length} B=${itemsB.length}`);
    // info 乱序：先应答 B 再应答 A
    for (const item of itemsB) {
      if (item.kind === 'tool_approval') {
        await ctx.rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: true }]);
      }
    }
    for (const item of pendA) {
      if (item.kind === 'tool_approval') {
        await ctx.rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: true }]);
      }
    }
    // info 两线程各自恢复执行、各自完成
    const [idleA, idleB] = await Promise.all([ctx.idle(ctx.thread, 120_000), ctx.idle(tidB, 120_000)]);
    ctx.assertH('H-BOTH-RESUME', idleA.ok && idleB.ok, `A=${idleA.ok} B=${idleB.ok}`);
    ctx.judgeThreads = [ctx.thread, tidB];
    ctx.addCriteria('R1', '线程级串行门互不阻塞：乱序应答后两线程各自恢复执行、各自完成');
    return {};
  },
});

/** W20-C04 审批挂起中删线程：门与等待器清理无残留 */
const c04 = ex('W20-C04', exemptPair(PAIR), {
  async run(ctx) {
    // info 线程删除后消息清空，计数与空巡检无意义
    ctx.skipMsgCheck = true;
    ctx.skipIdleCheck = true;
    const items = await triggerApproval(ctx, ctx.thread);
    ctx.assertH('H-GATE-HANG', items.length > 0, `items=${items.length}`);
    // info 挂审批中删除线程
    const del = await ctx.rpc.chat('threads:delete', [ctx.thread]);
    await sleep(2000);
    // info 后续查询无幽灵条目
    const after = await ctx.rpc.chat('chat:pendingInteractions', [ctx.thread]).catch(() => null);
    const ghosts = (after?.items ?? []).filter((i) => i.kind === 'tool_approval').length;
    ctx.assertH('H-NO-GHOST', del.ok === true && ghosts === 0, `del=${del.ok} ghosts=${ghosts}`);
    ctx.evidence.c04 = { del, ghosts };
    ctx.judgeThreads = [];
    const transcript = [
      '[user] W20-C04 审批挂起中删除线程',
      `[assistant] delete ok=${del.ok}; 删除后 pendingInteractions 幽灵条目=${ghosts}（期望 0）`,
    ].join('\n');
    ctx.addCriteria('R1', '删线程联动清理审批门与等待器：无幽灵条目、无崩溃');
    return { transcript };
  },
});

/** W20-C05 跨线程 abort 定向：A 停止且 B 完全不受影响 */
const c05 = ex('W20-C05', exemptPair(PAIR), {
  async run(ctx) {
    const tidB = await ctx.createThread('B');
    // info 先给 B 一条基线消息确立 B 时间线
    await ctx.sendAndWait(tidB, { text: '只回复 OK 两字' });
    // info A 流式中从 B 上下文 abort(A)
    await ctx.send(ctx.thread, { text: '写一篇八百字的长文介绍定向终止' });
    await sleep(2000);
    const abort = await ctx.rpc.chat('chat:abort', [ctx.thread]);
    ctx.assertH('H-ABORT-OK', abort.ok === true, JSON.stringify(abort.error ?? 'ok'));
    await ctx.idle(ctx.thread, 60_000);
    // info A 出现 aborted 标记
    const msgsA = await ctx.messages(ctx.thread);
    const aborted = msgsA.some((m) => m.status === 'aborted');
    ctx.assertH('H-ABORTED-MARK', aborted, `aborted=${aborted}`);
    // info B 的会话与队列不受影响：B 仍可正常收发
    const bOk = await ctx.sendAndWait(tidB, { text: '只回复 YES 两字' });
    ctx.assertH('H-B-UNAFFECTED', bOk.idle.ok && ctx.lastText(bOk.messages).length > 0, `idle=${bOk.idle.ok}`);
    ctx.judgeThreads = [ctx.thread, tidB];
    ctx.addCriteria('R1', 'abort 按 threadId 定向：A 停止且有 aborted 标记，B 的会话与队列完全不受影响');
    return {};
  },
});

/** W20-C06 队列归属隔离：abort(A) 后 A 队列清理、B 队列完好并消化 */
const c06 = ex('W20-C06', exemptPair(PAIR), {
  async run(ctx) {
    // info 阈值出队计数不确定（A abort 策略联动），跳过消息计数一致性
    ctx.skipMsgCheck = true;
    const tidB = await ctx.createThread('B');
    // info A/B 各先占线再入队 ×2，保证队列项驻留
    await ctx.send(ctx.thread, { text: '写一篇六百字的长文介绍队列隔离' });
    await ctx.send(tidB, { text: '写一篇六百字的长文介绍队列归属' });
    for (let i = 0; i < 2; i += 1) {
      await ctx.rpc.chat('queue:enqueue', [{ threadId: ctx.thread, text: `队列A-${i}` }]);
      await ctx.rpc.chat('queue:enqueue', [{ threadId: tidB, text: `队列B-${i}` }]);
    }
    // info queue:list 核对归属
    const [qA, qB] = await Promise.all([
      ctx.rpc.chat('queue:list', [ctx.thread]),
      ctx.rpc.chat('queue:list', [tidB]),
    ]);
    const aTexts = (qA.queue ?? []).map((q) => String(q.text));
    const bTexts = (qB.queue ?? []).map((q) => String(q.text));
    ctx.assertH(
      'H-QUEUE-OWN',
      aTexts.every((t) => t.startsWith('队列A')) && bTexts.every((t) => t.startsWith('队列B')),
      `A=${JSON.stringify(aTexts)} B=${JSON.stringify(bTexts)}`,
    );
    // info abort(A)：A 队列按策略回填/清理，记录实际
    await ctx.rpc.chat('chat:abort', [ctx.thread]);
    const qAAfter = await ctx.rpc.chat('queue:list', [ctx.thread]);
    ctx.evidence.c06 = { aLeft: (qAAfter.queue ?? []).length };
    // info B 队列完好并可继续消化
    const idleB = await ctx.idle(tidB, 180_000);
    const qBDone = await ctx.rpc.chat('queue:list', [tidB]);
    ctx.assertH('H-B-DRAINED', idleB.ok && (qBDone.queue ?? []).length === 0, `B left=${(qBDone.queue ?? []).length}`);
    ctx.judgeThreads = [tidB];
    ctx.addCriteria('R1', '队列按 threadId 隔离：abort(A) 只影响 A 的队列，B 队列完好并正常消化');
    return {};
  },
});

/** 波次导出（C07-C12 见 w20-cross-thread-b.mjs，同 wave 聚合） */
export default {
  wave: 'W20',
  title: '跨线程语义与并发信号量',
  cases: [c01, c02, c03, c04, c05, c06],
};

