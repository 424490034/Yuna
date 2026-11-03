/**
 * W23 上下文命中压测：稳定前缀缓存命中 + 持久规则/@引用内容命中 + 压缩前后计量收缩
 *
 * 双段口径：
 * 1) 计量/缓存段：稳定长前缀多轮复用后，usageStats 的 cacheReadTokens/warmRequests/hitRate 至少一项为正；
 * 2) 内容命中段：新线程无历史时，仍能命中 alwaysApply 规则与 @ 引用文件中的唯一锚点。
 */
import path from 'node:path';
import { ex, exemptPair } from '../lib/defs.mjs';
import { sleep } from '../../cdp-e2e/lib.mjs';

/** 豁免理由：上下文计量/缓存与内容注入场景驱动无自然模糊对照形态 */
const EXEMPT_REASON = '上下文计量/缓存与内容注入场景驱动无自然模糊对照形态';

/** 稳定前缀背景重复次数（CJK 约 1 token/字，保证缓存块足够大且可观测） */
const STABLE_PREFIX_REPEAT = 220;

/** 规则锚点（alwaysApply 规则，跨压缩仍应保留） */
const RULE_ANCHOR = 'ANCHOR-RULE-W23-7749';

/** @ 引用文件锚点 */
const FILE_ANCHOR = 'ANCHOR-FILE-W23-7749';

/** 从 /context 报告首行解析 used 百分比（解析失败返回 -1） */
function parseContextUsedPercent(text) {
  const match = String(text ?? '').match(/Context window:\s*(\d+)\s*tokens\s*\((\d+)%\s*used\)/i);
  return match ? Number(match[2]) : -1;
}

/** 从 /context 报告首行解析窗口 token（解析失败返回 -1） */
function parseContextWindow(text) {
  const match = String(text ?? '').match(/Context window:\s*(\d+)\s*tokens/i);
  return match ? Number(match[1]) : -1;
}

/** 从 /context 报告解析 History 分类 token（解析失败返回 -1） */
function parseContextHistoryTokens(text) {
  const match = String(text ?? '').match(/History\s+[^\n]*?(\d+)\s+tokens/i);
  return match ? Number(match[1]) : -1;
}

/** 轮询等待线程出现压缩卡（meta.compaction），返回最后消息快照 */
async function waitCompactionCard(ctx, threadId, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let messages = [];
  while (Date.now() < deadline) {
    messages = await ctx.messages(threadId).catch(() => []);
    if (messages.some((m) => Boolean(m?.meta?.compaction))) {
      return { card: true, messages };
    }
    await sleep(1500);
  }
  return { card: false, messages };
}

/** W23-C01 稳定前缀多轮复用 → provider 缓存命中与 token 计量落账 */
const c01 = ex('W23-C01', exemptPair(EXEMPT_REASON), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info 用量统计开关（缺省关闭时不会落 usage 事件）
    const before = await ctx.rpc.settings('get', {}).catch(() => null);
    const origUsage = before?.settings?.usageStats;
    const dataDir = path.join(ctx.seed.root, '.yuna-usage-w23');
    const enable = await ctx.rpc.settings('set', {
      settings: { usageStats: { enabled: true, dataDir } },
    });
    ctx.assertH('H-W23-C01-USAGE-ENABLED', enable.ok === true, JSON.stringify(enable.error ?? 'ok'));
    try {
      // info 稳定长前缀：同一段内容作为后续所有轮次的公共前缀，便于 provider 复用缓存
      const stablePrefix = `【稳定前缀背景】请记住下面这段背景，后续只回复 OK，不要复述。${'上下文稳定前缀背景材料，用于验证模型对已发送前缀的命中与复用。'.repeat(STABLE_PREFIX_REPEAT)}`;
      const first = await ctx.sendAndWait(ctx.thread, { text: stablePrefix }, { timeoutMs: 240_000 });
      ctx.assertH(
        'H-W23-C01-PREFIX-SENT',
        first.sendResp.ok === true && first.idle.ok,
        `ok=${first.sendResp.ok} idle=${first.idle.ok}`,
      );
      // info 连续短轮复用同一前缀
      let okRounds = 0;
      for (let i = 1; i <= 3; i += 1) {
        const round = await ctx.sendAndWait(ctx.thread, { text: `第 ${i} 轮：只回复 OK` }, { timeoutMs: 120_000 });
        if (round.sendResp.ok === true && round.idle.ok) {
          okRounds += 1;
        }
      }
      ctx.assertH('H-W23-C01-ROUNDS', okRounds === 3, `okRounds=${okRounds}/3`);
      // info 真实用量接口：turns/inputTokens 必须有落账
      const metricsResp = await ctx.rpc.chat('usageStats:threadMetrics', [ctx.thread]);
      const metrics = metricsResp?.metrics ?? {};
      const turns = Number(metrics.turns ?? 0);
      const inputTokens = Number(metrics.inputTokens ?? 0);
      const cacheReadTokens = Number(metrics.cacheReadTokens ?? 0);
      const cacheWriteTokens = Number(metrics.cacheWriteTokens ?? 0);
      const warmRequests = Number(metrics.warmRequests ?? 0);
      const hitRate = metrics.hitRate;
      ctx.assertH('H-W23-C01-METRICS', metricsResp?.ok === true && turns >= 3, `ok=${metricsResp?.ok} turns=${turns}`);
      ctx.assertH('H-W23-C01-INPUT', inputTokens > 0, `inputTokens=${inputTokens}`);
      // info 缓存命中判据：读缓存/预热请求/命中率任一为正（不同 provider 上报字段不同）
      const cacheHit =
        cacheReadTokens > 0 ||
        warmRequests > 0 ||
        (typeof hitRate === 'number' && hitRate > 0);
      ctx.assertH(
        'H-W23-C01-CACHE-HIT',
        cacheHit,
        `cacheRead=${cacheReadTokens} cacheWrite=${cacheWriteTokens} warm=${warmRequests} hitRate=${hitRate}`,
      );
      // info /context 计量口径可读且总量大于 0
      const contextReply = ctx.lastText(
        (await ctx.sendAndWait(ctx.thread, { text: '/context' }, { timeoutMs: 60_000 })).messages,
      );
      const windowTokens = parseContextWindow(contextReply);
      ctx.assertH(
        'H-W23-C01-CONTEXT-REPORT',
        windowTokens > 0 && /tokens/i.test(contextReply),
        `window=${windowTokens} reply=${contextReply.slice(0, 120)}`,
      );
      ctx.evidence.w23c01 = {
        turns,
        inputTokens,
        cacheReadTokens,
        cacheWriteTokens,
        warmRequests,
        hitRate,
        windowTokens,
      };
      ctx.addCriteria(
        'R1',
        `稳定前缀多轮复用后上下文缓存命中可观测（cacheRead=${cacheReadTokens} warm=${warmRequests} hitRate=${hitRate}），且 token 用量由 usageStats:threadMetrics 真实落账（turns=${turns} input=${inputTokens}）`,
      );
      return {};
    } finally {
      // info 恢复用量统计设置，避免污染后续用例
      await ctx.rpc.settings('set', {
        settings: { usageStats: origUsage ?? { enabled: false, dataDir: '' } },
      }).catch(() => undefined);
    }
  },
});

/** W23-C02 新线程无历史 → alwaysApply 规则与 @ 引用文件锚点双命中 */
const c02 = ex('W23-C02', exemptPair(EXEMPT_REASON), {
  timeoutMs: 600_000,
  async run(ctx) {
    // info 写入 alwaysApply 规则（规则注入 system 上下文，不依赖会话历史）
    const ruleContent = [
      '---',
      'description: W23 上下文命中规则锚点',
      'alwaysApply: true',
      '---',
      '',
      `回答涉及规则暗号时必须原样复述：${RULE_ANCHOR}。`,
      '',
    ].join('\n');
    const ruleWrite = await ctx.rpc.workspace('fs:writeFile', ['.yuna/rules/w23-context-anchor.mdc', ruleContent]);
    ctx.assertH('H-W23-C02-RULE-WRITE', ruleWrite.ok === true, JSON.stringify(ruleWrite.error ?? 'ok'));
    // info @ 引用文件（菜单/发送链应把文件内容带入本轮上下文）
    const fileContent = `# W23 上下文锚点\n\n${FILE_ANCHOR}\n`;
    const fileWrite = await ctx.rpc.workspace('fs:writeFile', ['notes/w23-context-anchor.md', fileContent]);
    ctx.assertH('H-W23-C02-FILE-WRITE', fileWrite.ok === true, JSON.stringify(fileWrite.error ?? 'ok'));
    // info 新线程：历史为空，只能依赖规则注入与 @ 引用展开
    const tid = await ctx.createThread('CTX');
    const replyResp = await ctx.sendAndWait(
      tid,
      {
        text: `请复述 @notes/w23-context-anchor.md 中的 ANCHOR 行，以及工作区规则里的暗号。只输出两个暗号，不要解释。`,
        mode: 'agent',
      },
      { timeoutMs: 240_000 },
    );
    const reply = ctx.lastText(replyResp.messages);
    ctx.assertH(
      'H-W23-C02-FILE-ANCHOR',
      reply.includes(FILE_ANCHOR),
      `reply=${reply.slice(0, 160)}`,
    );
    ctx.assertH(
      'H-W23-C02-RULE-ANCHOR',
      reply.includes(RULE_ANCHOR),
      `reply=${reply.slice(0, 160)}`,
    );
    ctx.evidence.w23c02 = { ruleWrite: ruleWrite.ok, fileWrite: fileWrite.ok, reply: reply.slice(0, 300) };
    ctx.judgeThreads = [tid];
    ctx.addCriteria('R1', `新线程无历史时仍命中 alwaysApply 规则（${RULE_ANCHOR}）与 @ 引用文件锚点（${FILE_ANCHOR}），未编造暗号`);
    return {};
  },
});

/** W23-C03 压缩前后 token 计量收缩，规则锚点跨压缩仍可召回 */
const c03 = ex('W23-C03', exemptPair(EXEMPT_REASON), {
  timeoutMs: 1_200_000,
  async run(ctx) {
    // info 规则锚点（alwaysApply，压缩后仍应保留）
    const ruleContent = [
      '---',
      'description: W23 压缩保留规则锚点',
      'alwaysApply: true',
      '---',
      '',
      `回答涉及规则暗号时必须原样复述：${RULE_ANCHOR}。`,
      '',
    ].join('\n');
    const ruleWrite = await ctx.rpc.workspace('fs:writeFile', ['.yuna/rules/w23-compact-anchor.mdc', ruleContent]);
    ctx.assertH('H-W23-C03-RULE-WRITE', ruleWrite.ok === true, JSON.stringify(ruleWrite.error ?? 'ok'));
    // info 多轮填充形成可压缩历史（每轮约 1k 汉字）
    let okRounds = 0;
    for (let i = 1; i <= 7; i += 1) {
      const filler = '压缩计量填充材料，用于制造可被摘要的历史区间。'.repeat(55);
      const round = await ctx.sendAndWait(
        ctx.thread,
        { text: `第 ${i} 轮填充：${filler}请只回复“第${i}轮完成”` },
        { timeoutMs: 180_000 },
      );
      if (round.sendResp.ok === true && round.idle.ok) {
        okRounds += 1;
      }
    }
    ctx.assertH('H-W23-C03-ROUNDS', okRounds >= 6, `okRounds=${okRounds}/7`);
    // info 压缩前 /context 报告
    const beforeReply = ctx.lastText(
      (await ctx.sendAndWait(ctx.thread, { text: '/context' }, { timeoutMs: 60_000 })).messages,
    );
    const beforePct = parseContextUsedPercent(beforeReply);
    // info History 分类 token（精确于四舍五入后的百分比）
    const beforeHistory = parseContextHistoryTokens(beforeReply);
    ctx.assertH(
      'H-W23-C03-BEFORE-REPORT',
      beforePct >= 0 && beforeHistory > 0,
      `beforePct=${beforePct} beforeHistory=${beforeHistory} reply=${beforeReply.slice(0, 120)}`,
    );
    // info 手动压缩并等待压缩卡落库
    await ctx.sendAndWait(ctx.thread, { text: '/compact' }, { timeoutMs: 240_000 });
    const card = await waitCompactionCard(ctx, ctx.thread, 150_000);
    ctx.assertH('H-W23-C03-COMPACT-CARD', card.card === true, `messages=${card.messages.length}`);
    // info 压缩后先做一轮召回：让上下文归因快照按压缩后历史刷新，再读 /context
    const recall = await ctx.sendAndWait(
      ctx.thread,
      { text: '只输出工作区规则里的暗号，不要解释。' },
      { timeoutMs: 120_000 },
    );
    const recallText = ctx.lastText(recall.messages);
    ctx.assertH('H-W23-C03-RULE-KEPT', recallText.includes(RULE_ANCHOR), `reply=${recallText.slice(0, 160)}`);
    // info 压缩后 /context 报告：History 分类应真实下降
    const afterReply = ctx.lastText(
      (await ctx.sendAndWait(ctx.thread, { text: '/context' }, { timeoutMs: 60_000 })).messages,
    );
    const afterPct = parseContextUsedPercent(afterReply);
    const afterHistory = parseContextHistoryTokens(afterReply);
    ctx.assertH(
      'H-W23-C03-SHRINK',
      afterHistory >= 0 && afterHistory < beforeHistory,
      `beforeHistory=${beforeHistory} afterHistory=${afterHistory} beforePct=${beforePct}% afterPct=${afterPct}%`,
    );
    ctx.evidence.w23c03 = {
      okRounds,
      beforePct,
      afterPct,
      beforeHistory,
      afterHistory,
      compactCard: card.card,
      ruleKept: recallText.includes(RULE_ANCHOR),
    };
    ctx.addCriteria(
      'R1',
      `压缩卡真实落库，History 上下文 token 从 ${beforeHistory} 降到 ${afterHistory}，且规则锚点（${RULE_ANCHOR}）跨压缩仍可召回`,
    );
    return {};
  },
});

/** 波次导出（W23：上下文命中双段） */
export default {
  wave: 'W23',
  title: '上下文命中与计量校准',
  cases: [c01, c02, c03],
};
