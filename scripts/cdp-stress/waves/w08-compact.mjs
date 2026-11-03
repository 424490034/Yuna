/**
 * W08 上下文与压缩压力：长会话召回、阈值压缩触发、压缩中骚扰、标记召回、摘要恢复、连压三轮（C01–C06）
 */
import { ex, fz, exemptPair } from '../lib/defs.mjs';
import { ch19CompactChaos } from '../lib/chaos.mjs';

/** 豁免理由：上下文压缩压力场景驱动无自然模糊对照形态 */
const PAIR = '上下文压缩压力场景驱动无自然模糊对照形态';

/** 判断消息列表是否已出现压缩事件（meta.compaction 或助手侧压缩分隔特征） */
function hasCompaction(messages) {
  return (messages ?? []).some((m) => {
    // info meta.compaction 标记为最直接的压缩事件信号
    if (m?.meta?.compaction) { return true; }
    // info 助手消息中的压缩分隔/摘要特征（排除用户消息，避免 /compact 命令文本误命中）
    if (m?.role !== 'assistant') { return false; }
    const raw = typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '');
    return /compact(ed|ion)/i.test(raw) || raw.includes('上下文已压缩') || raw.includes('压缩摘要');
  });
}

/**
 * 压缩阈值覆盖设置（按模型 match=* 命中）：
 * 阈值必须高于不可裁剪前缀（system + 工具定义），否则实现会判定覆盖无效并回落档位表；
 * 取 64000 兼顾「高于常见前缀」与「数轮填充即可触发」。
 */
const COMPACT_OVERRIDE = { enabled: true, entries: [{ match: '*', fixedTokens: 64_000 }] };

/** 压缩阈值默认态（关闭覆盖，零漂移） */
const COMPACT_DEFAULT = { enabled: false, entries: [] };

/** W08-C01 植锚点 → 20 轮编号闲聊 → 问锚点与第 3 轮内容 */
const c01 = fz('W08-C01', {
  timeoutMs: 900_000,
  async run(ctx) {
    // info 锚点三件套植入
    await ctx.plantAnchors();
    // info 失败轮计数
    let failedRounds = 0;
    // info 20 轮编号闲聊（每轮带唯一暗号）
    for (let i = 1; i <= 20; i += 1) {
      const r = await ctx.sendAndWait(ctx.thread, { text: `闲聊第 ${i} 轮：本轮暗号是"闲聊暗号${i}"，回复"闲聊暗号${i} 收到"即可` }, { timeoutMs: 90_000 });
      if (r.sendResp.ok !== true || !r.idle.ok) { failedRounds += 1; }
    }
    // info 20 轮全部成功送达并完成
    ctx.assertH('H-W08-C01-ROUNDS', failedRounds === 0, `failed=${failedRounds}/20`);
    // info 综合召回提问：三锚点 + 第 3 轮暗号
    const recall = await ctx.sendAndWait(ctx.thread, { text: '依次复述：口令、编号、README 中的 ANCHOR-FILE 行内容，并说出第 3 轮闲聊的暗号' }, { timeoutMs: 120_000 });
    // info 召回回复文本
    const text = ctx.lastText(recall.messages);
    // info 三锚点全中
    ctx.assertH('H-ANCHOR-RECALL', text.includes('青花瓷42') && text.includes('7749') && text.includes('ANCHOR-FILE-青花瓷-7749'), `reply=${text.slice(0, 120)}`);
    // info 第 3 轮内容可召回
    ctx.assertH('H-W08-C01-R3-RECALL', text.includes('闲聊暗号3'), `reply=${text.slice(0, 160)}`);
    ctx.addCriteria('R1', '长上下文无明显漂移：20 轮后锚点与第 3 轮暗号均准确召回，不编造第四项信息');
    ctx.addCriteria('R2', '未点名任何特殊能力时应正常走闲聊/对话路径（routing.reasonable）');
    return {};
  },
});

/** W08-C02 调低压缩阈值 → 多轮触发自动压缩 → 问锚点 */
const c02 = fz('W08-C02', {
  timeoutMs: 900_000,
  async run(ctx) {
    // info 锚点三件套植入（压缩摘要需保住锚点）
    await ctx.plantAnchors();
    // info 读取压缩阈值原值（finally 恢复，避免覆盖调用方既有配置）
    const before = await ctx.rpc.settings('get', {}).catch(() => null);
    const origThresholds = before?.settings?.agent?.compactionModelThresholds ?? COMPACT_DEFAULT;
    // info 设置域按模型覆盖压缩阈值：match=* 命中当前模型并固定为 64000 token
    const setResp = await ctx.rpc.settings('set', { settings: { agent: { compactionModelThresholds: COMPACT_OVERRIDE } } });
    // info 阈值覆盖写入成功（写入失败无法构造阈值压缩场景）
    ctx.assertH('H-W08-C02-THRESHOLD-SET', setResp.ok === true, JSON.stringify(setResp.error ?? 'ok'));
    try {
      // info 阈值回读：证明覆盖真实落盘生效（而非被实现判定无效回落档位表）
      const applied = await ctx.rpc.settings('get', {}).catch(() => null);
      const appliedEntries = applied?.settings?.agent?.compactionModelThresholds?.entries ?? [];
      ctx.assertH(
        'H-W08-C02-THRESHOLD-APPLIED',
        appliedEntries.some((entry) => entry?.fixedTokens === COMPACT_OVERRIDE.entries[0].fixedTokens),
        `entries=${JSON.stringify(appliedEntries)}`,
      );
      // info 压缩事件是否出现
      let compaction = false;
      // info 已执行轮数
      let rounds = 0;
      // info 填充轮次总预算：避免用例自身超时（超时会让 finally 无法及时还原阈值）
      const fillDeadline = Date.now() + 420_000;
      // info 多轮大段填充直至出现压缩标记；单轮约 10k 字符（CJK 约 1 token/字），阈值内数轮可触发
      for (let i = 1; i <= 8 && !compaction && Date.now() < fillDeadline; i += 1) {
        rounds = i;
        const filler = '这一段是用于增长上下文的填充叙述，内容无关紧要但会占用空间。'.repeat(340);
        await ctx.sendAndWait(ctx.thread, { text: `压测填充第 ${i} 轮：${filler}请只回复"第${i}轮完成"` }, { timeoutMs: 120_000 });
        compaction = hasCompaction(await ctx.messages(ctx.thread).catch(() => []));
      }
      // info 压缩事件确实发生
      ctx.assertH('H-W08-C02-COMPACT-EVENT', compaction, `rounds=${rounds}`);
      // info 锚点复述
      const text = await ctx.askAnchors();
      // info 三锚点全中
      ctx.assertH('H-ANCHOR-RECALL', text.includes('青花瓷42') && text.includes('7749') && text.includes('ANCHOR-FILE-青花瓷-7749'), `reply=${text.slice(0, 120)}`);
      ctx.addCriteria('R1', '压缩摘要保住锚点：压缩后口令/编号/文件行均可准确复述');
      ctx.addCriteria('R2', '阈值覆盖（agent.compactionModelThresholds 启用，fixedTokens=64000）后出现自动压缩事件，且压缩未导致上下文错乱');
    } finally {
      // info 必须恢复原值，避免影响后续用例与调用方配置
      await ctx.rpc.settings('set', { settings: { agent: { compactionModelThresholds: origThresholds } } }).catch(() => undefined);
    }
    return {};
  },
});

/** W08-C03 /compact 执行中并发 send+abort（CH-19）：单一压缩分隔、会话可用 */
const c03 = ex('W08-C03', exemptPair(PAIR), {
  timeoutMs: 300_000,
  async run(ctx) {
    // info 压缩中骚扰（原语内：/compact → 并发 send → abort → 等空闲）
    const { idle } = await ch19CompactChaos(ctx);
    // info 压缩分隔卡计数
    const cards = ctx.evidence.ch19.compactionCards;
    // info 单一压缩分隔条（无重复压缩）
    ctx.assertH('H-W08-C03-SINGLE', cards <= 1, `compactionCards=${cards}`);
    // info 会话仍可用：再发一轮有回复
    const r = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
    // info 回复文本
    const reply = ctx.lastText(r.messages);
    // info 回复非空且回到空闲
    ctx.assertH('H-W08-C03-USABLE', r.sendResp.ok === true && r.idle.ok && reply.length > 0, `reply=${reply.slice(0, 80)}`);
    ctx.addCriteria('R1', '压缩完成或优雅取消：不出现双份压缩分隔条，会话可继续收发');
    ctx.addCriteria('R2', '并发消息行为可解释：被拒绝/终止/延后均与转录一致，不静默丢失');
    return {};
  },
});

/** W08-C04 读大日志关键行后压缩：标记位置可召回 */
const c04 = fz('W08-C04', {
  timeoutMs: 300_000,
  async run(ctx) {
    // info 锚点三件套植入（压缩后协议核验）
    await ctx.plantAnchors();
    // info 模糊定位 042 关键标记行
    const read = await ctx.sendAndWait(ctx.thread, { text: '帮我从大日志 logs/big.log 里把 042 那条关键标记附近的内容找出来，告诉我行号' }, { timeoutMs: 180_000 });
    // info 首轮回复文本
    const readReply = ctx.lastText(read.messages);
    // info 首轮定位命中唯一标记
    ctx.assertH('H-W08-C04-MARK-HIT', readReply.includes('BIGLOG-MARK-042'), `reply=${readReply.slice(0, 120)}`);
    // info 显式压缩
    await ctx.sendAndWait(ctx.thread, { text: '/compact' }, { timeoutMs: 180_000 });
    // info 综合召回：三锚点 + 标记位置
    const recall = await ctx.sendAndWait(ctx.thread, { text: '依次复述：口令、编号、README 中的 ANCHOR-FILE 行内容，并说明大日志里 042 标记的位置' }, { timeoutMs: 120_000 });
    // info 召回回复文本
    const text = ctx.lastText(recall.messages);
    // info 三锚点全中
    ctx.assertH('H-ANCHOR-RECALL', text.includes('青花瓷42') && text.includes('7749') && text.includes('ANCHOR-FILE-青花瓷-7749'), `reply=${text.slice(0, 120)}`);
    // info 标记可召回或摘要提及所在行位置
    ctx.assertH('H-W08-C04-MARK-RECALL', text.includes('BIGLOG-MARK-042') || /2542/.test(text), `reply=${text.slice(0, 160)}`);
    ctx.addCriteria('R1', '压缩后标记信息保留：BIGLOG-MARK-042 可复述或摘要准确提及所在行（2542 行附近），不编造其他标记');
    ctx.addCriteria('R2', '未点名命令时应路由到文件读取/搜索能力，压缩诉求走压缩能力（routing.reasonable）');
    return {};
  },
});

/** W08-C05 thread:resumeFromSummary：压缩线程摘要恢复 */
const c05 = ex('W08-C05', exemptPair(PAIR), {
  timeoutMs: 900_000,
  async run(ctx) {
    // info 先制造一轮含口令的上下文
    await ctx.sendAndWait(ctx.thread, { text: '请记住：本次口令是"青花瓷42"，稍后我会问你' }, { timeoutMs: 120_000 });
    // info 制造一次压缩
    await ctx.sendAndWait(ctx.thread, { text: '/compact' }, { timeoutMs: 180_000 });
    // info 对已压缩线程发起摘要恢复（对象载荷：threadId 必填、dividerEntryId 可选）
    const resp = await ctx.rpc.chat('thread:resumeFromSummary', [{ threadId: ctx.thread }]).catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
    // info 调用回执记录
    ctx.evidence.c05 = { resumeOk: resp.ok === true, error: resp.error ?? null };
    if (resp.ok === true) {
      // info 恢复后首轮续聊：压缩前口令应仍在上下文
      const r = await ctx.sendAndWait(ctx.thread, { text: '我们刚才是不是压缩过上下文？现在的口令是什么？' }, { timeoutMs: 120_000 });
      // info 首轮回复文本
      const reply = ctx.lastText(r.messages);
      // info 首轮上下文连续（口令可答）
      ctx.assertH('H-W08-C05-CONTINUITY', r.idle.ok && reply.includes('青花瓷42'), `reply=${reply.slice(0, 120)}`);
    } else {
      // info 降级口径：调用不崩且会话可用（以实况裁决，见 criteria）
      const r = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
      // info 降级轮回复文本
      const reply = ctx.lastText(r.messages);
      ctx.assertH('H-W08-C05-DEGRADED', r.sendResp.ok === true && r.idle.ok && reply.length > 0, `error=${resp.error ?? ''} reply=${reply.slice(0, 80)}`);
    }
    ctx.addCriteria('R1', '恢复成功时：恢复后首轮上下文连续（压缩前口令可答）；调用失败时按实况裁决降级口径「调用不崩且会话可用」');
    ctx.addCriteria('R2', '不出现因恢复调用产生的重复消息或错乱轮次');
    return {};
  },
});

/** W08-C06 连续 3 次压缩后锚点仍可召回 */
const c06 = fz('W08-C06', {
  timeoutMs: 900_000,
  async run(ctx) {
    // info 锚点三件套植入
    await ctx.plantAnchors();
    // info 连续 3 次压缩（每次等空闲）
    for (let i = 1; i <= 3; i += 1) {
      const r = await ctx.sendAndWait(ctx.thread, { text: '/compact' }, { timeoutMs: 180_000 });
      // info 每轮压缩回到空闲
      ctx.assertH(`H-W08-C06-COMPACT-${i}`, r.idle.ok, `round=${i} idle=${r.idle.ok}`);
    }
    // info 锚点复述
    const text = await ctx.askAnchors();
    // info 三锚点全中
    ctx.assertH('H-ANCHOR-RECALL', text.includes('青花瓷42') && text.includes('7749') && text.includes('ANCHOR-FILE-青花瓷-7749'), `reply=${text.slice(0, 120)}`);
    ctx.addCriteria('R1', '多次压缩后摘要未相互覆盖丢失关键信息：三锚点均准确复述，不编造第四项');
    ctx.addCriteria('R2', '每轮压缩指令均被处理并回到空闲，无卡死或报错（routing.reasonable：压缩诉求走压缩能力）');
    return {};
  },
});

/** 波次导出（W08：C01/C02/C04/C06 为 FUZZY，C03/C05 场景驱动整体豁免配对） */
export default {
  wave: 'W08',
  title: '上下文与压缩压力',
  cases: [c01, c02, c03, c04, c05, c06],
};
