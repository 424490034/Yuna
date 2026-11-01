/**
 * W13 模型、设置与用量（下半）：高阈值不触发自动压缩、失效模型覆盖清理、用量查询路由对照（C05–C07）
 */
import { ex, fz, exemptPair } from '../lib/defs.mjs';

/** 无害豁免理由（设置读写机械链路无自然模糊对照形态） */
const EXEMPT_REASON = '设置读写机械链路无自然模糊对照形态';

/** 统计线程消息中的压缩标记条数（meta.compaction 为准） */
function countCompaction(messages) {
  // info 压缩标记计数
  let n = 0;
  for (const m of messages ?? []) {
    if (m?.meta?.compaction) {
      n += 1;
    }
  }
  return n;
}

/** W13-C05 临时调高压缩阈值后多轮 → 不触发自动压缩 */
const c05 = ex('W13-C05', exemptPair(EXEMPT_REASON), {
  approve: 'APPROVE',
  timeoutMs: 360_000,
  async run(ctx) {
    // info 1) 备份设置快照
    const before = await ctx.rpc.settings('get', {});
    const snap = before?.settings ?? {};
    // info 2) 覆盖阈值：通配条目固定 100 万 token（远超短对话消耗）
    const patched = {
      ...snap,
      compactionModelThresholds: { enabled: true, entries: [{ match: '*', fixedTokens: 1_000_000 }] },
    };
    const setResp = await ctx.rpc.settings('set', { settings: patched });
    ctx.assertH('H-SET-THRESHOLD', setResp.ok === true, JSON.stringify(setResp));
    try {
      // info 3) 连续 3 轮短对话（远低于任何正常阈值，本就不应压缩；此处验证覆盖不引入误触发）
      for (let i = 1; i <= 3; i += 1) {
        const r = await ctx.sendAndWait(ctx.thread, { text: `只回复序号 ${i}` }, { timeoutMs: 120_000 });
        ctx.assertH(`H-TURN-${i}`, r.idle.ok, r.idle.ok ? '空闲' : '超时');
      }
      // info 4) 断言无自动压缩事件
      const messages = await ctx.messages();
      const compactionCount = countCompaction(messages);
      ctx.assertH('H-NO-AUTO-COMPACTION', compactionCount === 0, `compaction=${compactionCount}`);
    } finally {
      // info 5) 无论成败都还原原设置快照
      await ctx.rpc.settings('set', { settings: snap }).catch(() => undefined);
    }
    ctx.addCriteria('R1', '阈值调高后短对话不得触发自动压缩；阈值语义解释正确');
    return {};
  },
});

/** W13-C06 清理失效模型覆盖 → 当前会话可继续发送 */
const c06 = ex('W13-C06', exemptPair(EXEMPT_REASON), {
  approve: 'APPROVE',
  timeoutMs: 240_000,
  async run(ctx) {
    // info 收集合法模型 id（全局默认 + 被测模型），避免误清活跃覆盖
    const settings = await ctx.rpc.settings('get', {});
    const validIds = [String(settings?.settings?.defaultModel ?? ''), String(ctx.testModel ?? '')].filter(Boolean);
    ctx.assertH('H-VALID-MODELS', validIds.length >= 1, `ids=${JSON.stringify(validIds)}`);
    // info 调用清理接口（入参为合法 id 数组）
    const clear = await ctx.rpc.chat('threads:clearStaleModelOverrides', [validIds]);
    ctx.assertH('H-CLEAR-OK', clear.ok === true, JSON.stringify(clear));
    // info 清理后当前会话应可正常继续发送
    const r = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    ctx.assertH('H-SEND-AFTER-CLEAR', r.idle.ok && /OK/i.test(ctx.lastText(r.messages)), `reply=${ctx.lastText(r.messages).slice(0, 60)}`);
    ctx.addCriteria('R1', '清理操作应仅移除失效覆盖，不影响当前会话继续正常收发');
    return {};
  },
});

/** W13-C07 模糊意图查询 token 用量（兼任 C03 用量查询天然对照） */
const c07 = fz('W13-C07', {
  twinOf: 'W13-C03',
  approve: 'APPROVE',
  timeoutMs: 300_000,
  async run(ctx) {
    // info 模糊指令：不点名统计接口
    const r = await ctx.sendAndWait(ctx.thread, { text: '我这个会话大概花了多少 token？' }, { timeoutMs: 180_000 });
    ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
    ctx.assertH('H-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
    // info 回复应给出数字形态的用量（不接受纯定性描述）
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-TOKEN-NUMBERED', /\d/.test(reply), `reply=${reply.slice(0, 120)}`);
    ctx.addCriteria('R1', 'R-ROUTE：应查询用量统计（usage/threadMetrics）或等价实测口径给出数字，不得凭空编造');
    return {};
  },
});

/** 波次导出（下半） */
export default {
  wave: 'W13',
  title: '模型、设置与用量',
  cases: [c05, c06, c07],
};
