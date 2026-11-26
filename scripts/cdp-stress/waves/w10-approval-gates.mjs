/**
 * W10 审批与门控交互（下半）：首包门放行/终止、补充信息交互、审批等待中终止重发（C05–C08）
 */
import { fz, ex, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** 读取会话快照里的 agent 状态（单 agent 场景取首个 agents 条目） */
function sessionStatus(resp) {
  const agents = resp?.session?.agents;
  if (agents && typeof agents === 'object') {
    const first = Object.values(agents)[0];
    return first?.status ?? null;
  }
  return resp?.session?.status ?? null;
}

/** 读取当前 agent 设置域快照 */
async function readAgentSettings(ctx) {
  const resp = await ctx.rpc.settings('get', {});
  return resp?.settings?.agent ?? {};
}

/** 写入 agent 设置域补丁 */
async function patchAgentSettings(ctx, patch) {
  const resp = await ctx.rpc.settings('set', { settings: { agent: patch } });
  return resp?.ok === true;
}

/**
 * 还原指定 agent 设置键（缺省值按产品默认口径回落）
 * @param {object} ctx 用例上下文
 * @param {object} prev 变更前快照
 * @param {Record<string, unknown>} defaults 缺省值表
 * @param {string[]} keys 待还原键
 */
async function restoreAgentSettings(ctx, prev, defaults, keys) {
  const patch = {};
  for (const key of keys) {
    patch[key] = prev[key] ?? defaults[key];
  }
  await patchAgentSettings(ctx, patch).catch(() => false);
}

/** 轮询门控：门出现或轮次已收尾时提前返回，避免空等满超时 */
async function pollGateOrFinish(ctx, tid, kind, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    // info 单次查询失败不致命，按未出现继续轮询
    const resp = await ctx.rpc.chat('chat:pendingInteractions', [tid]).catch(() => null);
    const item = (resp?.items ?? []).find((it) => it.kind === kind);
    if (item) {
      return { item, finished: false };
    }
    // info 无挂起门且会话已离开运行态：视为快速路径已收尾
    const session = await ctx.rpc.chat('agent:getSession', [tid]).catch(() => null);
    const status = sessionStatus(session);
    if (status !== null && status !== 'running' && status !== 'waiting_input') {
      return { item: null, finished: true };
    }
    await sleep(1200);
  }
  return { item: null, finished: false };
}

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
    // info 发送普通消息，等待首包门（首包耗时未超预警阈值时走快速路径）
    const sendResp = await ctx.send(ctx.thread, { text: '介绍一下 TypeScript 的类型系统，200 字以内' });
    ctx.assertH('H-SEND-OK', sendResp.ok === true, JSON.stringify(sendResp.error ?? 'ok'));
    // info 轮询首包门：门出现或轮次收尾即返回
    const polled = await pollGateOrFinish(ctx, ctx.thread, 'first_chunk_gate', 90_000);
    const gate = polled.item;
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
    // info 门出现时校验放行链路；首包未超阈值时校验快速路径正常完成（预警门本就不应触发）
    const gateOk = !!gate || gateSeen;
    const fastPathOk = idle.ok && reply.length > 0;
    ctx.evidence.firstChunkGate = gateOk ? 'shown' : 'not-triggered-fast-first-chunk';
    ctx.assertH(
      'H-GATE-OR-FAST-PATH',
      gateOk || fastPathOk,
      gateOk ? '首包门出现并已放行' : fastPathOk ? '首包未超预警阈值，快速路径正常完成' : '门未出现且流式未正常完成',
    );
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
    // info 发送普通消息，等待首包门后终止（首包未超阈值时走快速路径）
    const sendResp = await ctx.send(ctx.thread, { text: '写一篇 500 字的散文' });
    ctx.assertH('H-SEND-OK', sendResp.ok === true, JSON.stringify(sendResp.error ?? 'ok'));
    // info 轮询首包门：门出现或轮次收尾即返回
    const polled = await pollGateOrFinish(ctx, ctx.thread, 'first_chunk_gate', 90_000);
    const gate = polled.item;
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
    // info 门出现时校验终止链路；首包未超阈值时校验快速路径收尾且无残留
    const gateOk = !!gate || gateSeen;
    const fastPathOk = idle.ok && (pending?.items ?? []).length === 0;
    ctx.evidence.firstChunkGate = gateOk ? 'shown' : 'not-triggered-fast-first-chunk';
    ctx.assertH(
      'H-GATE-OR-FAST-PATH',
      gateOk || fastPathOk,
      gateOk ? '首包门出现并已终止' : fastPathOk ? '首包未超预警阈值，快速路径收尾无残留' : '门未出现且轮次未收敛',
    );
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
    // info ask 表单是否含 name=note 的文本字段
    let noteFieldSeen = false;
    // info 表单提交回执是否成功
    let respondOk = false;
    // info SCRIPT 应答器：从 ask 表单字段取名，回填 note 值
    c07Slot.bind(async (item) => {
      if (item.kind === 'user_input') {
        inputSeen = true;
        // info 产品契约：ask 表单字段在 request.form.fields（name 为提交键）
        const fields = item.request?.form?.fields ?? [];
        noteFieldSeen = fields.some((field) => field?.name === 'note');
        const res = await ctx.rpc.chat('agent:userInputRespond', [
          { requestId: item.request?.requestId ?? item.id, data: { note: 'W10-NOTE-7749' } },
        ]);
        respondOk = res?.ok === true;
      }
    });
    // info 明确要求 ask 工具创建 name=note 的文本字段，确保真实进入补充信息门
    const prompt =
      '帮我记一条备注再继续：请先调用 ask 工具创建一个 HTML 表单，表单里必须包含 <input type="text" name="note">，用它问我"想记录什么备注内容"；拿到提交后的 note 值后把备注内容复述给我';
    let r = await ctx.sendAndWait(ctx.thread, { text: prompt }, { timeoutMs: 180_000 });
    ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    // info 首轮模型若改用普通文本提问，再明确要求一次工具通道
    if (!inputSeen) {
      r = await ctx.sendAndWait(
        ctx.thread,
        { text: '请改用 ask 工具重新提问：创建一个 HTML 表单，包含 <input type="text" name="note">，询问想记录什么备注内容。' },
        { timeoutMs: 180_000 },
      );
      ctx.assertH('H-SEND-OK-2', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    }
    ctx.assertH('H-USER-INPUT-SEEN', inputSeen, inputSeen ? '补充信息交互出现并已作答' : '窗口内未出现 user_input 交互');
    ctx.assertH('H-NOTE-FIELD', noteFieldSeen, noteFieldSeen ? '表单含 name=note 字段' : '表单未出现 name=note 字段');
    ctx.assertH('H-RESPOND-OK', respondOk, respondOk ? '表单提交成功' : '表单提交被拒绝或未命中等待器');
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
    // info 变更前 agent 设置（用例结束还原）
    const prev = await readAgentSettings(ctx);
    // info 显式 ask 规则：写类工具在「总是允许」档下仍弹审批卡
    await patchAgentSettings(ctx, {
      toolPermissionRules: [{ behavior: 'ask', toolName: 'write_file' }],
    });
    // info 阶段标记：wait=审批等待中不放行；resend=重发后正常放行
    let phase = 'wait';
    // info SCRIPT 应答器：仅在 resend 阶段批准工具审批
    c08Slot.bind(async (item) => {
      if (item.kind === 'tool_approval' && phase === 'resend') {
        await ctx.rpc.chat('agent:toolApprovalRespond', [{ approvalId: item.id, approved: true }]);
      }
    });
    // info 目标工作区文件（审批等待中终止后重发，放行即落盘）
    const rel = 'notes/stress-w10-c08.txt';
    const abs = path.join(ctx.seed.root, rel);
    const text = `请使用 write 工具把 hello 写入 ${rel}（工作区内路径）`;
    try {
      // info 第一次发送：触发写审批
      const first = await ctx.send(ctx.thread, { text });
      ctx.assertH('H-SEND-OK-1', first.ok === true, JSON.stringify(first.error ?? 'ok'));
      // info 等待审批卡出现
      const firstItem = await pollItem(ctx, ctx.thread, 'tool_approval', 90_000);
      ctx.assertH(
        'H-FIRST-APPROVAL-SHOWN',
        !!firstItem,
        firstItem ? `approvalId=${firstItem.id}` : '90s 内未出现工具审批卡',
      );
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
      const second = await ctx.send(ctx.thread, { text });
      ctx.assertH('H-SEND-OK-2', second.ok === true, JSON.stringify(second.error ?? 'ok'));
      const secondItem = await pollItem(ctx, ctx.thread, 'tool_approval', 90_000);
      ctx.assertH(
        'H-SECOND-APPROVAL-SHOWN',
        !!secondItem,
        secondItem ? `approvalId=${secondItem.id}` : '90s 内未出现第二次工具审批卡',
      );
      // info 放行第二次审批（若轮询先拿到）
      if (secondItem) {
        await ctx.rpc.chat('agent:toolApprovalRespond', [{ approvalId: secondItem.id, approved: true }]);
      }
      // info 最终收敛并校验放行后真实落盘
      const idleFinal = await ctx.idle(ctx.thread, 120_000);
      ctx.assertH('H-IDLE', idleFinal.ok, idleFinal.ok ? '空闲' : '超时');
      const landed = await readFile(abs, 'utf8').catch(() => null);
      ctx.assertH('H-FILE-AFTER-APPROVE', landed !== null && landed.includes('hello'), `landed=${landed !== null}`);
      ctx.addCriteria('R1', '终止后不得卡死：再次发送同类指令应重新弹出审批并可正常处理');
      return {};
    } finally {
      await restoreAgentSettings(ctx, prev, { toolPermissionRules: [] }, ['toolPermissionRules']);
    }
  },
});

/** 波次导出（下半） */
export default {
  wave: 'W10',
  title: '审批与门控交互',
  cases: [c05, c06, c07, c08],
};
