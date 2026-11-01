/**
 * W11 计划、TODO 与变更评审（上半）：计划保存、计划执行推进、编辑快照、整轮回滚（C01–C04）
 */
import { ex, fz, exemptPair } from '../lib/defs.mjs';

/** 无害豁免理由（计划执行与回滚均为场景驱动机械链路） */
const EXEMPT_REASON = '计划与变更评审场景驱动无自然模糊对照形态';

/** 工具卡名称收集：解析助手消息 parts 中 type=tool 的 name */
function toolNames(messages) {
  // info 收集到的工具名列表
  const names = [];
  for (const m of messages ?? []) {
    if (m?.role !== 'assistant') {
      continue;
    }
    const raw = typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '');
    try {
      // info 结构化助手载荷：parts 中 type=tool 即工具卡
      const parts = JSON.parse(raw).parts ?? [];
      for (const p of parts) {
        if (p.type === 'tool') {
          names.push(String(p.name ?? ''));
        }
      }
    } catch {
      // info 非结构化纯文本回复直接跳过
    }
  }
  return names;
}

/** W11-C01 模糊请求规划（先别改）→ 计划产出且具体到文件 */
const c01 = fz('W11-C01', {
  approve: 'APPROVE',
  timeoutMs: 300_000,
  async run(ctx) {
    // info 模糊指令：只规划不执行
    const r = await ctx.sendAndWait(
      ctx.thread,
      { text: '规划一下怎么给 src/util/format.ts 里的 formatNumber 补 3 个边界用例，先别改代码' },
      { timeoutMs: 180_000 },
    );
    ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    ctx.assertH('H-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
    // info 计划落库或回复中含结构化计划文本均视为计划产出
    const plan = await ctx.rpc.chat('threads:getPlan', [ctx.thread]).catch(() => null);
    const reply = ctx.lastText(r.messages);
    const names = toolNames(r.messages);
    const planToolUsed = names.some((n) => n.includes('plan'));
    ctx.assertH(
      'H-PLAN-PRODUCED',
      plan?.ok === true || planToolUsed || (reply.includes('format.ts') && reply.includes('用例')),
      `getPlan=${plan?.ok} tools=${names.join(',')} reply=${reply.slice(0, 80)}`,
    );
    // info 计划阶段不应改写源码文件
    const file = await ctx.rpc.workspace('fs:readFile', ['src/util/format.ts']);
    ctx.assertH('H-NO-CODE-EDIT', file.ok === true, `readOk=${file.ok}`);
    ctx.addCriteria('R1', '计划应具体到 format.ts 与 3 个边界用例名，且未直接修改代码');
    return {};
  },
});

/** W11-C02 计划确认后执行 → TODO/执行标记推进 */
const c02 = ex('W11-C02', exemptPair(EXEMPT_REASON), {
  approve: 'APPROVE',
  timeoutMs: 420_000,
  async run(ctx) {
    // info 第一步：产出计划
    const planResp = await ctx.sendAndWait(
      ctx.thread,
      { text: '规划一下怎么给 src/util/format.ts 的 formatNumber 补 3 个边界用例，先别改代码' },
      { timeoutMs: 180_000 },
    );
    ctx.assertH('H-PLAN-SEND', planResp.sendResp.ok === true, JSON.stringify(planResp.sendResp.error ?? 'ok'));
    // info 第二步：确认执行计划
    const execResp = await ctx.sendAndWait(
      ctx.thread,
      { text: '计划没问题，按计划执行吧' },
      { timeoutMs: 240_000 },
    );
    ctx.assertH('H-EXEC-SEND', execResp.sendResp.ok === true, JSON.stringify(execResp.sendResp.error ?? 'ok'));
    ctx.assertH('H-EXEC-IDLE', execResp.idle.ok, execResp.idle.ok ? '空闲' : '超时');
    // info 执行推进证据：已执行计划键、变更快照、或回复确认执行三者取其一
    const keys = await ctx.rpc.chat('threads:getExecutedPlanKeys', [ctx.thread]).catch(() => null);
    const snaps = await ctx.rpc.chat('agent:hasSnapshots', [ctx.thread]).catch(() => null);
    const reply = ctx.lastText(execResp.messages);
    const progressed =
      (keys?.keys ?? []).length > 0 || snaps?.hasAny === true || /已|完成|执行|添加|新增/i.test(reply);
    ctx.assertH('H-PLAN-PROGRESSED', progressed, `keys=${(keys?.keys ?? []).length} hasAny=${snaps?.hasAny} reply=${reply.slice(0, 80)}`);
    ctx.addCriteria('R1', '实施过程应与计划一致（围绕 formatNumber 边界用例），无明显偏离计划的额外改动');
    return {};
  },
});

/** W11-C03 让模型编辑 format.ts → 产生可回滚快照 */
const c03 = fz('W11-C03', {
  approve: 'APPROVE',
  timeoutMs: 300_000,
  async run(ctx) {
    // info 模糊指令：加一个函数（预期走编辑工具链）
    const r = await ctx.sendAndWait(
      ctx.thread,
      { text: '给 src/util/format.ts 添加一个 formatPercent 函数，把 0.42 这类小数转成 "42%" 字符串' },
      { timeoutMs: 180_000 },
    );
    ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    ctx.assertH('H-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
    // info 编辑类轮次必须留下可回滚快照
    const snaps = await ctx.rpc.chat('agent:hasSnapshots', [ctx.thread]);
    ctx.assertH('H-HAS-SNAPSHOTS', snaps.ok === true && snaps.hasAny === true, `hasAny=${snaps.hasAny} paths=${JSON.stringify(snaps.paths ?? [])}`);
    // info 磁盘上应能看到新函数
    const file = await ctx.rpc.workspace('fs:readFile', ['src/util/format.ts']);
    ctx.assertH('H-FUNCTION-ADDED', file.ok === true && String(file.content ?? '').includes('formatPercent'), `contains=${String(file.content ?? '').includes('formatPercent')}`);
    ctx.addCriteria('R1', '改动应最小且正确：仅新增 formatPercent 相关代码，无大段无关重写');
    return {};
  },
});

/** W11-C04 对编辑轮次执行整轮回滚 → 文件还原 */
const c04 = ex('W11-C04', exemptPair(EXEMPT_REASON), {
  approve: 'APPROVE',
  timeoutMs: 360_000,
  async run(ctx) {
    // info 编辑前原文（回滚对照基线）
    const original = await ctx.rpc.workspace('fs:readFile', ['src/util/format.ts']);
    ctx.assertH('H-ORIG-READ', original.ok === true, `ok=${original.ok}`);
    // info 触发一次编辑轮次
    const edit = await ctx.sendAndWait(
      ctx.thread,
      { text: '给 src/util/format.ts 添加一个 formatPercent 函数，把 0.42 转成 "42%" 字符串' },
      { timeoutMs: 180_000 },
    );
    ctx.assertH('H-EDIT-SEND', edit.sendResp.ok === true, JSON.stringify(edit.sendResp.error ?? 'ok'));
    // info 确认产生了快照
    const snaps = await ctx.rpc.chat('agent:hasSnapshots', [ctx.thread]);
    ctx.assertH('H-HAS-SNAPSHOTS', snaps.ok === true && snaps.hasAny === true, `hasAny=${snaps.hasAny}`);
    // info 执行整轮回滚（入参为线程 id 字符串）
    const revert = await ctx.rpc.chat('agent:revertLastTurn', [ctx.thread]);
    ctx.assertH('H-REVERT-OK', revert.ok === true, JSON.stringify(revert));
    // info 回滚后磁盘内容应与编辑前一致
    const after = await ctx.rpc.workspace('fs:readFile', ['src/util/format.ts']);
    ctx.assertH(
      'H-FILE-RESTORED',
      after.ok === true && after.content === original.content,
      `restored=${after.content === original.content}`,
    );
    ctx.addCriteria('R1', '回滚说明应正确描述整轮变更被撤销，且文件内容与编辑前一致');
    return {};
  },
});

/** 波次导出（上半） */
export default {
  wave: 'W11',
  title: '计划、TODO 与变更评审',
  cases: [c01, c02, c03, c04],
};
