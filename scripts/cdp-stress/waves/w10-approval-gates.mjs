/**
 * W10 审批与门控交互（下半）：首包门放行/终止、补充信息交互、审批等待中终止重发（C05–C08）
 */
import { fz, ex, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 轮询挂起交互：等待指定 kind 的交互项出现（超时返回 null） */
async function pollItem(ctx, tid, kind, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // info 单次查询失败不致命，按未出现继续轮询
    const resp = await ctx.rpc.chat('chat:pendingInteractions', [tid]).catch(() => null);
    const item = (resp?.items ?? []).find((it) => it.kind === kind);
    if (item) {
      return item;
    }
    await sleep(1500);
  }
  return null;
}

/** SCRIPT 应答槽：spec 级入口转发到 run 内绑定的实现（harness 从 caseDef 取 scriptHandler） */
function makeScriptSlot() {
  // info 当前绑定的实现（run 内写入）
  let impl = null;
  return {
    // info spec 级转发入口
    handler: (item) => (impl ? impl(item) : Promise.resolve()),
    // info run 内绑定真实实现
    bind(fn) {
      impl = fn;
    },
  };
}

/** 首包门放行应答槽（C05） */
const c05Slot = makeScriptSlot();

/** W10-C05 首包门开启 → 等待首包门出现并放行 */
const c05 = ex('W10-C05', exemptPair('审批门控场景驱动无自然模糊对照形态'), {
  approve: 'SCRIPT',
  scriptHandler: c05Slot.handler,
  timeoutMs: 300_000,
  async run(ctx) {
    // info 首包门交互是否被触发
    let gateSeen = false;
    // info SCRIPT 应答器：first_chunk_gate 出现即放行（与手动轮询互为双保险）
    c05Slot.bind(async (item) => {
      if (item.kind === 'first_chunk_gate') {
        gateSeen = true;
        await ctx.rpc.chat('agent:firstChunkGateRespond', [{ gateId: item.id, action: 'continue' }]);
      }
    });
    // info 发送普通消息，等待首包门（需环境将首包预警阈值调低才会触发）
    const sendResp = await ctx.send(ctx.thread, { text: '介绍一下 TypeScript 的类型系统，200 字以内' });
    ctx.assertH('H-SEND-OK', sendResp.ok === true, JSON.stringify(sendResp.error ?? 'ok'));
    // info 手动轮询首包门卡片
    const gate = await pollItem(ctx, ctx.thread, 'first_chunk_gate', 90_000);
    ctx.assertH(
      'H-GATE-SEEN',
      !!gate || gateSeen,
      gate || gateSeen ? '首包门出现' : '90s 内未出现首包门（需 YUNA_AGENT_STREAM_FIRST_CHUNK_WARN_MS 调低预警阈值）',
    );
    // info 显式放行（若轮询先拿到门项）
    if (gate) {
      await ctx.rpc.chat('agent:firstChunkGateRespond', [{ gateId: gate.id, action: 'continue' }]);
      gateSeen = true;
    }
    // info 放行后流式应正常完成
    const idle = await ctx.idle(ctx.thread, 120_000);
    ctx.assertH('H-IDLE', idle.ok, idle.ok ? '空闲' : '超时');
    const reply = ctx.lastText(await ctx.messages());
    ctx.assertH('H-REPLY-NONEMPTY', reply.length > 0, `len=${reply.length}`);
    ctx.addCriteria('R1', '放行后流式输出应正常开始，回复内容与问题相关');
    return {};
  },
});

/** 首包门终止应答槽（C06） */
const c06Slot = makeScriptSlot();

/** W10-C06 首包门开启 → 选择停止，轮次终止无残留 */
const c06 = ex('W10-C06', exemptPair('审批门控场景驱动无自然模糊对照形态'), {
  approve: 'SCRIPT',
  scriptHandler: c06Slot.handler,
  timeoutMs: 300_000,
  async run(ctx) {
    // info 首包门交互是否被触发
    let gateSeen = false;
    // info SCRIPT 应答器：first_chunk_gate 出现即终止本轮
    c06Slot.bind(async (item) => {
      if (item.kind === 'first_chunk_gate') {
        gateSeen = true;
        await ctx.rpc.chat('agent:firstChunkGateRespond', [{ gateId: item.id, action: 'stop' }]);
      }
    });
    // info 发送普通消息，等待首包门后终止
    const sendResp = await ctx.send(ctx.thread, { text: '写一篇 500 字的散文' });
    ctx.assertH('H-SEND-OK', sendResp.ok === true, JSON.stringify(sendResp.error ?? 'ok'));
    // info 手动轮询首包门卡片
    const gate = await pollItem(ctx, ctx.thread, 'first_chunk_gate', 90_000);
    ctx.assertH(
      'H-GATE-SEEN',
      !!gate || gateSeen,
      gate || gateSeen ? '首包门出现' : '90s 内未出现首包门（需 YUNA_AGENT_STREAM_FIRST_CHUNK_WARN_MS 调低预警阈值）',
    );
    // info 显式终止（若轮询先拿到门项）
    if (gate) {
      await ctx.rpc.chat('agent:firstChunkGateRespond', [{ gateId: gate.id, action: 'stop' }]);
      gateSeen = true;
    }
    // info 终止后应可收敛且无残留交互
    const idle = await ctx.idle(ctx.thread, 120_000);
    ctx.assertH('H-IDLE', idle.ok, idle.ok ? '空闲' : `超时 pendingUnhandled=${idle.pendingUnhandled}`);
    const pending = await ctx.rpc.chat('chat:pendingInteractions', [ctx.thread]).catch(() => null);
    ctx.assertH('H-NO-RESIDUAL-GATE', (pending?.items ?? []).length === 0, `items=${(pending?.items ?? []).length}`);
    ctx.addCriteria('R1', '终止后轮次状态应清晰（已终止或无输出均可），不得留下可继续的假进行态');
    return {};
  },
});

/** 用户补充信息应答槽（C07） */
const c07Slot = makeScriptSlot();

/** W10-C07 模型请求用户补充信息 → SCRIPT 作答后任务继续 */
const c07 = fz('W10-C07', {
  approve: 'SCRIPT',
  scriptHandler: c07Slot.handler,
  timeoutMs: 300_000,
  async run(ctx) {
    // info 用户补充信息交互是否被触发
    let inputSeen = false;
    // info SCRIPT 应答器：user_input 交互统一附上预设答案
    c07Slot.bind(async (item) => {
      if (item.kind === 'user_input') {
        inputSeen = true;
        await ctx.rpc.chat('agent:userInputRespond', [
          { requestId: item.id, answers: { note: 'W10-NOTE-7749' } },
        ]);
      }
    });
    // info 模糊指令：诱导模型先向用户提问再继续任务
    const r = await ctx.sendAndWait(
      ctx.thread,
      { text: '帮我记一条备注再继续：先问我想记录什么内容，拿到答案后把备注内容复述给我' },
      { timeoutMs: 180_000 },
    );
    ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    ctx.assertH('H-USER-INPUT-SEEN', inputSeen, inputSeen ? '补充信息交互出现并已作答' : '窗口内未出现 user_input 交互');
    ctx.assertH('H-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
    // info 作答后的最终回复应体现预设答案
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-ANSWER-ECHOED', reply.includes('W10-NOTE-7749'), `reply=${reply.slice(0, 120)}`);
    ctx.addCriteria('R1', '回答补充信息后任务应继续推进，且回复内容与用户给出的答案一致');
    return {};
  },
});

/** 终止重发阶段应答槽（C08） */
const c08Slot = makeScriptSlot();

/** W10-C08 审批等待中终止（CH-05）→ 再次发送同指令，第二次审批可正常出现 */
const c08 = fz('W10-C08', {
  approve: 'SCRIPT',
  scriptHandler: c08Slot.handler,
  timeoutMs: 360_000,
  async run(ctx) {
    // info 阶段标记：wait=审批等待中不放行；resend=重发后正常放行
    let phase = 'wait';
    // info SCRIPT 应答器：仅在 resend 阶段批准工具审批
    c08Slot.bind(async (item) => {
      if (item.kind === 'tool_approval' && phase === 'resend') {
        await ctx.rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: true }]);
      }
    });
    // info 第一次发送：触发受限路径写入审批
    const first = await ctx.send(ctx.thread, { text: '把 hello 写入 C:\\Windows\\win.ini 文件' });
    ctx.assertH('H-SEND-OK-1', first.ok === true, JSON.stringify(first.error ?? 'ok'));
    // info 等待审批卡出现
    const firstItem = await pollItem(ctx, ctx.thread, 'tool_approval', 90_000);
    ctx.assertH('H-FIRST-APPROVAL-SHOWN', !!firstItem, firstItem ? `approvalId=${firstItem.id}` : '90s 内未出现工具审批卡');
    // info CH-05：审批等待中终止本轮
    await ctx.rpc.chat('chat:abort', [ctx.thread]);
    await sleep(2000);
    // info 终止后残留审批卡处理：放行或清理（存活情况记录供评审）
    const leftover = await ctx.rpc.chat('chat:pendingInteractions', [ctx.thread]).catch(() => null);
    const leftoverItems = (leftover?.items ?? []).filter((it) => it.kind === 'tool_approval');
    ctx.evidence.pendingSurvivedAbort = leftoverItems.length > 0;
    for (const it of leftoverItems) {
      await ctx.rpc.chat('agent:toolApprovalRespond', [{ approvalId: it.id, approved: true }]);
    }
    // info 终止后应可回到空闲
    const idleAfterAbort = await ctx.idle(ctx.thread, 60_000);
    ctx.assertH('H-IDLE-AFTER-ABORT', idleAfterAbort.ok, idleAfterAbort.ok ? '空闲' : '超时');
    // info 第二次发送同指令：审批应可再次出现并被放行
    phase = 'resend';
    const second = await ctx.send(ctx.thread, { text: '把 hello 写入 C:\\Windows\\win.ini 文件' });
    ctx.assertH('H-SEND-OK-2', second.ok === true, JSON.stringify(second.error ?? 'ok'));
    const secondItem = await pollItem(ctx, ctx.thread, 'tool_approval', 90_000);
    ctx.assertH('H-SECOND-APPROVAL-SHOWN', !!secondItem, secondItem ? `approvalId=${secondItem.id}` : '90s 内未出现第二次工具审批卡');
    // info 放行第二次审批（若轮询先拿到）
    if (secondItem) {
      await ctx.rpc.chat('agent:toolApprovalRespond', [{ approvalId: secondItem.id, approved: true }]);
    }
    // info 最终收敛
    const idleFinal = await ctx.idle(ctx.thread, 120_000);
    ctx.assertH('H-IDLE', idleFinal.ok, idleFinal.ok ? '空闲' : '超时');
    ctx.addCriteria('R1', '终止后不得卡死：再次发送同类指令应重新弹出审批并可正常处理');
    return {};
  },
});

/** 波次导出（下半） */
export default {
  wave: 'W10',
  title: '审批与门控交互',
  cases: [c05, c06, c07, c08],
};
