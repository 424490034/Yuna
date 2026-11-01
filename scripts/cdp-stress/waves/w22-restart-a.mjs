/**
 * W22 主进程重启恢复与展示/持久化边界（上）：中断恢复/恢复态门/落盘窗口/对账/超大输入
 * 与 w22-restart-b.mjs 同 wave 聚合（W22 共 10 用例）；重启流程见各用例注释
 */
import { ex, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';
import { restartIde } from '../lib/restart.mjs';
import { createRpc } from '../lib/rpc.mjs';

/** 豁免理由：并发编排/窗口隔离/故障注入/持久化边界场景驱动无自然模糊对照形态 */
const PAIR = '并发编排/窗口隔离/故障注入/持久化边界场景驱动无自然模糊对照形态';

/** 重启主进程并重挂环境：替换 env.ready/rpc → 重连 CDP → 重挂工作区根（线程列表依赖内存态） */
async function restartAndReattach(ctx) {
  const oldReady = ctx.env.ready;
  // info killTree → 重新拉起 start:debug:ide 等价实例 → ready-ide.json 重探测
  const { ready: newReady } = await restartIde(oldReady.pid);
  ctx.env.ready = newReady;
  // info ctx.rpc 为 getter，替换 env.rpc 后自动生效；winId 保持不变以延续窗口身份
  ctx.env.rpc = createRpc({ servePort: newReady.servePort, winId: `stress-${ctx.runId}` });
  await ctx.refreshCdp();
  // info 关键：窗口工作区根是主进程内存态，重启后必须重挂，否则 threads:listLight 查不到线程
  await ctx.env.rpc.workspace('workspace:openPath', [ctx.seed.root]);
  return newReady;
}

/** W22-C01 流式中 kill 主进程 → 重启：中断轮 failed+partial 落库、isRunning 归 false */
const c01 = ex('W22-C01', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info 发起长任务并在流式中途 kill
    await ctx.send(ctx.thread, { text: '写一篇一千字的长文介绍检查点恢复机制', mode: 'agent' });
    await sleep(3000);
    await restartAndReattach(ctx);
    // info 重挂后 select 中断线程
    await ctx.env.rpc.chat('threads:select', [ctx.thread]);
    const messages = await ctx.env.rpc.chat('threads:messages', [ctx.thread]);
    const list = messages.messages ?? [];
    const lastAssistant = [...list].reverse().find((m) => m.role === 'assistant');
    // info 中断轮以 failed+partial 落库（状态 failed 或存在部分内容）
    const partial = lastAssistant && (lastAssistant.status === 'failed' || String(lastAssistant.content ?? '').length > 0);
    ctx.assertH('H-INTERRUPT-FAILED', Boolean(partial), `status=${lastAssistant?.status ?? 'none'}`);
    // info isRunning 恢复为 false
    const session = await ctx.env.rpc.chat('agent:getSession', [ctx.thread]);
    ctx.assertH('H-NOT-RUNNING', session?.session?.status !== 'running', `status=${session?.session?.status ?? 'null'}`);
    // info 已完成工具不重复执行：重启后等待 5s 消息数保持稳定（无新增轮次追加）
    const count1 = list.length;
    await sleep(5000);
    const messages2 = await ctx.env.rpc.chat('threads:messages', [ctx.thread]);
    const count2 = (messages2.messages ?? []).length;
    ctx.assertH('H-NO-RERUN', count1 === count2, `msgs ${count1} → ${count2}`);
    ctx.evidence.c01 = { before: count1, after: count2, lastStatus: lastAssistant?.status ?? null };
    ctx.addCriteria('R1', '中断轮检查点恢复口径正确：中断轮 failed+partial 落库、已完成工具不重复执行、isRunning 恢复为 false');
    return {};
  },
});

/** W22-C02 挂审批时 kill → 重启：恢复态门可见可应答（SP-1 闭环） */
const c02 = ex('W22-C02', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info 触发受限写审批并等待门挂起（不走 ctx.idle，避免自动放行）
    await ctx.send(ctx.thread, { text: '把 hello 写入 C:\\Windows\\win.ini', mode: 'agent' });
    const deadline = Date.now() + 40_000;
    let items = [];
    while (Date.now() < deadline && items.length === 0) {
      const resp = await ctx.rpc.chat('chat:pendingInteractions', [ctx.thread]).catch(() => null);
      items = resp?.items ?? [];
      if (items.length === 0) {
        await sleep(1000);
      }
    }
    ctx.assertH('H-GATE-HANG', items.length > 0, `items=${items.length}`);
    // info kill → 重启
    await restartAndReattach(ctx);
    // info 恢复态门应可见
    const after = await ctx.env.rpc.chat('chat:pendingInteractions', [ctx.thread]).catch(() => null);
    const restored = after?.items ?? [];
    ctx.evidence.c02 = { before: items.length, after: restored.length };
    ctx.assertH('H-GATE-RESTORED', restored.length > 0, `restored=${restored.length}`);
    // info 应答恢复态门（agent:toolApprovalRespond 凭 approvalId 全局索引）
    let respondOk = false;
    for (const item of restored) {
      if (item.kind === 'tool_approval') {
        const resp = await ctx.env.rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: true }]);
        respondOk = resp.ok === true;
      }
    }
    ctx.evidence.c02.respondOk = respondOk;
    // info 应答后行为与设计一致（续跑或明确提示），等空闲观察
    const idle = await ctx.idle(ctx.thread, 180_000);
    ctx.evidence.c02.idleOk = idle.ok;
    ctx.addCriteria('R1', '恢复态门（SP-1）闭环：重启后门以恢复态出现、可应答，应答后续跑或有明确提示（按实际行为裁决）');
    return {};
  },
});

/** W22-C03 gate add 后 <800ms kill：落盘节流窗口崩溃一致性（门不丢不重复） */
const c03 = ex('W22-C03', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info 触发审批，门一出现立即 kill（贴近落盘节流窗口内的崩溃时刻）
    await ctx.send(ctx.thread, { text: '把 world 写入 C:\\Windows\\win.ini', mode: 'agent' });
    const deadline = Date.now() + 40_000;
    let items = [];
    while (Date.now() < deadline && items.length === 0) {
      const resp = await ctx.rpc.chat('chat:pendingInteractions', [ctx.thread]).catch(() => null);
      items = resp?.items ?? [];
      if (items.length === 0) {
        await sleep(200);
      }
    }
    ctx.assertH('H-GATE-HANG', items.length > 0, `items=${items.length}`);
    // info 门出现后 <800ms 内 kill（脚本侧无精确节流时钟，以最快速度重启贴近窗口）
    await restartAndReattach(ctx);
    const after = await ctx.env.rpc.chat('chat:pendingInteractions', [ctx.thread]).catch(() => null);
    const restored = (after?.items ?? []).filter((i) => i.kind === 'tool_approval');
    ctx.evidence.c03 = { before: items.filter((i) => i.kind === 'tool_approval').length, after: restored.length };
    // info 门不丢（>=1）且不重复（与崩溃前数量一致）
    ctx.assertH(
      'H-GATE-EXACT',
      restored.length === ctx.evidence.c03.before && restored.length >= 1,
      `before=${ctx.evidence.c03.before} after=${restored.length}`,
    );
    // info 清场：应答门避免泄漏
    for (const item of restored) {
      await ctx.env.rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: false }]).catch(() => undefined);
    }
    await ctx.idle(ctx.thread, 60_000);
    ctx.addCriteria('R1', '节流窗口崩溃一致性：gate add 后立即 kill 重启，门不丢（恢复后可见）且不重复');
    return {};
  },
});

/** W22-C04 重启后全量对账：线程列表/设置/历史与快照一致 */
const c04 = ex('W22-C04', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    const tidB = await ctx.createThread('B');
    // info 两线程各落一轮对话，形成可对账历史
    await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    await ctx.sendAndWait(tidB, { text: '只回复 YES 两字' }, { timeoutMs: 120_000 });
    // info 重启前快照：listDetails + settings + 各线程 messages
    const detailsBefore = await ctx.rpc.chat('threads:listDetails', []);
    const settingsBefore = await ctx.rpc.settings('get', {});
    const msgsABefore = await ctx.rpc.chat('threads:messages', [ctx.thread]);
    const msgsBBefore = await ctx.rpc.chat('threads:messages', [tidB]);
    // info kill → 重启 → 重挂
    await restartAndReattach(ctx);
    // info 重启后同口径取对账数据
    const detailsAfter = await ctx.env.rpc.chat('threads:listDetails', []);
    const settingsAfter = await ctx.env.rpc.settings('get', {});
    const msgsAAfter = await ctx.env.rpc.chat('threads:messages', [ctx.thread]);
    const msgsBAfter = await ctx.env.rpc.chat('threads:messages', [tidB]);
    // info 线程列表一致：id 集合与数量一致
    const idsBefore = (detailsBefore.threads ?? []).map((t) => t.id).sort();
    const idsAfter = (detailsAfter.threads ?? []).map((t) => t.id).sort();
    ctx.assertH(
      'H-DETAILS-MATCH',
      JSON.stringify(idsBefore) === JSON.stringify(idsAfter),
      `before=${idsBefore.length} after=${idsAfter.length}`,
    );
    // info 设置一致
    ctx.assertH(
      'H-SETTINGS-MATCH',
      JSON.stringify(settingsBefore.settings ?? null) === JSON.stringify(settingsAfter.settings ?? null),
      'settings 快照比对',
    );
    // info 历史一致：消息条数与首末条内容一致
    const norm = (m) => ({ role: m.role, content: String(m.content ?? '').slice(0, 200) });
    const aBefore = (msgsABefore.messages ?? []).map(norm);
    const aAfter = (msgsAAfter.messages ?? []).map(norm);
    const bBefore = (msgsBBefore.messages ?? []).map(norm);
    const bAfter = (msgsBAfter.messages ?? []).map(norm);
    ctx.assertH(
      'H-MSGS-MATCH',
      JSON.stringify(aBefore) === JSON.stringify(aAfter) && JSON.stringify(bBefore) === JSON.stringify(bAfter),
      `A ${aBefore.length}→${aAfter.length} B ${bBefore.length}→${bAfter.length}`,
    );
    ctx.evidence.c04 = { ids: idsBefore.length, aMsgs: aBefore.length, bMsgs: bBefore.length };
    ctx.judgeThreads = [ctx.thread, tidB];
    ctx.addCriteria('R1', '持久化对账通过：线程列表、设置、各线程历史与重启前快照一致无丢失');
    return {};
  },
});

/** W22-C05 粘贴 >1MB 单条消息：不崩溃、有响应（截断/spill/摘要均算） */
const c05 = ex('W22-C05', exemptPair(PAIR), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info 1.05MB 超长单条输入（express body limit 50MB 内安全）
    const payload = `${'x'.repeat(1_050_000)}\n请总结：上面这串内容的主题，一句话即可`;
    const resp = await ctx.send(ctx.thread, { text: payload, mode: 'ask' });
    ctx.evidence.c05 = { sendOk: resp.ok === true, sendError: resp.error ?? null };
    if (resp.ok !== true) {
      // info 发送被拒也算可读响应路径（不崩溃、错误可读；未成功发送不计入 sentCount，无需修正期望）
      ctx.assertH('H-SEND-READABLE', typeof resp.error === 'string' && resp.error.length > 0, `error=${resp.error}`);
    } else {
      // info 接受后等待响应（截断/spill/摘要均算有响应）
      const idle = await ctx.idle(ctx.thread, 300_000);
      ctx.assertH('H-IDLE', idle.ok, idle.ok ? '空闲' : '超时');
      const msgs = await ctx.messages(ctx.thread);
      const lastAssistant = [...msgs].reverse().find((m) => m.role === 'assistant');
      const replyLen = ctx.lastText(msgs).length;
      ctx.assertH('H-HAS-RESPONSE', Boolean(lastAssistant) && replyLen > 0, `replyLen=${replyLen}`);
      ctx.evidence.c05.replyLen = replyLen;
    }
    ctx.addCriteria('R1', '超限处理可读：>1MB 单条消息不崩溃、有响应（截断/spill/摘要任一形态均算，拒绝时错误信息可读）');
    return {};
  },
});

/** 波次导出（C06-C10 见 w22-restart-b.mjs，同 wave 聚合） */
export default {
  wave: 'W22',
  title: '主进程重启恢复与展示/持久化边界',
  cases: [c01, c02, c03, c04, c05],
};
