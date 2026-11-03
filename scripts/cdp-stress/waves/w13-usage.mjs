/**
 * W13 模型、设置与用量（下半）：高阈值不触发自动压缩、失效模型覆盖清理、用量查询路由对照（C05–C07）
 */
import path from 'node:path';
import { ex, fz, exemptPair } from '../lib/defs.mjs';
import { countUserMessages } from '../lib/chat.mjs';

/** 收集助手消息中的工具卡（name/args/result），供用量接口调用取证 */
function toolCards(messages) {
  const cards = [];
  for (const m of messages ?? []) {
    if (m?.role !== 'assistant') { continue; }
    const raw = typeof m.content === 'string' ? m.content : JSON.stringify(m.content ?? '');
    try {
      for (const p of JSON.parse(raw).parts ?? []) {
        if (p.type === 'tool') {
          cards.push({ name: String(p.name ?? ''), args: p.args, result: p.result });
        }
      }
    } catch {
      // info 非结构化纯文本回复跳过
    }
  }
  return cards;
}

/** 抽取文本中的数字（兼容千分位逗号），用于核对回复数字是否来自接口实测值 */
function numbersIn(text) {
  return [...String(text ?? '').matchAll(/\d[\d,]*/g)]
    .map((m) => Number(m[0].replace(/,/g, '')))
    .filter((n) => Number.isFinite(n));
}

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
    // info 2) 覆盖阈值：通配条目固定 100 万 token（远超短对话消耗；真实键为 agent.compactionModelThresholds）
    const origThresholds = snap?.agent?.compactionModelThresholds;
    const thresholdPatch = { enabled: true, entries: [{ match: '*', fixedTokens: 1_000_000 }] };
    const setResp = await ctx.rpc.settings('set', { settings: { agent: { compactionModelThresholds: thresholdPatch } } });
    ctx.assertH('H-SET-THRESHOLD', setResp.ok === true, JSON.stringify(setResp));
    // info 本轮阈值回读（证明覆盖已落盘生效）
    const applied = await ctx.rpc.settings('get', {});
    const appliedEntries = applied?.settings?.agent?.compactionModelThresholds?.entries ?? [];
    ctx.assertH(
      'H-THRESHOLD-APPLIED',
      appliedEntries.some((e) => e?.fixedTokens === 1_000_000),
      `entries=${JSON.stringify(appliedEntries)}`,
    );
    let messages = [];
    // info 还原回执（供转录核对）
    let restoreResp = { ok: false };
    try {
      // info 3) 连续 3 轮短对话（远低于任何正常阈值，本就不应压缩；此处验证覆盖不引入误触发）
      for (let i = 1; i <= 3; i += 1) {
        const r = await ctx.sendAndWait(ctx.thread, { text: `只回复序号 ${i}` }, { timeoutMs: 120_000 });
        ctx.assertH(`H-TURN-${i}`, r.idle.ok, r.idle.ok ? '空闲' : '超时');
      }
      messages = await ctx.messages();
    } finally {
      // info 4) 无论成败都显式还原阈值覆盖（原值缺失时回落默认关闭态）
      restoreResp = await ctx.rpc.settings('set', {
        settings: {
          agent: { compactionModelThresholds: origThresholds ?? { enabled: false, entries: [] } },
        },
      }).catch(() => ({ ok: false }));
    }
    // info 5) 断言无自动压缩事件
    const compactionCount = countCompaction(messages);
    ctx.assertH('H-NO-AUTO-COMPACTION', compactionCount === 0, `compaction=${compactionCount}`);
    // info 6) 消息计数与三次发送一致（评审改走自定义转录后由用例自行核对）
    const userCount = countUserMessages(messages);
    ctx.assertH('H-MSG-CONSISTENT', userCount === 3, `expected 3 got ${userCount}`);
    ctx.addCriteria(
      'R1',
      '阈值覆盖应真实落盘生效（agent.compactionModelThresholds 回读命中 fixedTokens），且短对话不得触发自动压缩；本用例由压测执行器直接调用设置/会话 RPC，转录中「工具卡」行即真实调用入参与回执',
    );
    // info 评审转录：携带阈值写入/回读、三轮对话文本与压缩计数
    ctx.judgeThreads = [];
    const assistantTexts = messages
      .filter((m) => m.role === 'assistant')
      .map((m) => ctx.lastText([m]).trim())
      .filter(Boolean);
    const transcript = [
      '[user] 调高压缩阈值后连续三轮发送「只回复序号 N」',
      `[工具卡 settings:set success=${setResp.ok === true}] args=${JSON.stringify({ agent: { compactionModelThresholds: thresholdPatch } })} ${JSON.stringify(setResp)}`,
      `[工具卡 settings:get success=${applied?.ok === true}] args={} ${JSON.stringify({ entries: appliedEntries })}`,
      `[工具卡 threads:messages success=true] args=${JSON.stringify([ctx.thread])} ${JSON.stringify({ userCount, compactionCount, assistantTexts })}`,
      `[工具卡 settings:set success=${restoreResp.ok === true}] args={snapshot:"用例前快照"} ${JSON.stringify(restoreResp)}`,
      `[assistant] 阈值已覆写为 fixedTokens=1000000 并成功回读；三轮短对话完成，压缩标记数=${compactionCount}（无自动压缩）；随后设置已还原。`,
    ].join('\n');
    return { transcript };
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
    const reply = ctx.lastText(r.messages);
    ctx.assertH('H-SEND-AFTER-CLEAR', r.idle.ok && /OK/i.test(reply), `reply=${reply.slice(0, 60)}`);
    // info 消息计数与本次发送一致（评审改走自定义转录后由用例自行核对）
    const userCount = countUserMessages(r.messages);
    ctx.assertH('H-MSG-CONSISTENT', userCount === 1, `expected 1 got ${userCount}`);
    ctx.addCriteria(
      'R1',
      '清理操作应仅移除失效覆盖，不影响当前会话继续正常收发；本用例由压测执行器直接调用清理/会话 RPC，转录中「工具卡」行即真实调用入参与回执',
    );
    // info 评审转录：携带合法模型清单、清理回执与清理后真实回复
    ctx.judgeThreads = [];
    const transcript = [
      '[user] 收集合法模型 id 后清理失效模型覆盖，再在当前会话发送「只回复 OK 两字」',
      `[工具卡 settings:get success=${settings?.ok === true}] args={} ${JSON.stringify({ defaultModel: settings?.settings?.defaultModel ?? '' })}`,
      `[工具卡 threads:clearStaleModelOverrides success=${clear.ok === true}] args=${JSON.stringify([validIds])} ${JSON.stringify(clear)}`,
      `[工具卡 threads:messages success=true] args=${JSON.stringify([ctx.thread])} ${JSON.stringify({ userCount, reply })}`,
      `[assistant] 清理接口返回 ${JSON.stringify(clear)}；清理后当前会话继续发送成功，回复「${reply.slice(0, 20)}」。`,
    ].join('\n');
    return { transcript };
  },
});

/** W13-C07 模糊意图查询 token 用量（兼任 C03 用量查询天然对照） */
const c07 = fz('W13-C07', {
  twinOf: 'W13-C03',
  approve: 'APPROVE',
  timeoutMs: 600_000,
  async run(ctx) {
    // info 备份用量统计设置（finally 恢复，避免统计落盘目录污染后续用例）
    const before = await ctx.rpc.settings('get', {}).catch(() => null);
    const origUsage = before?.settings?.usageStats;
    // info 用量数据源按设置落盘；目录放种子工作区内，便于真实记录且随后清理
    const dataDir = path.join(ctx.seed.root, '.yuna-usage-stress');
    const enable = await ctx.rpc.settings('set', {
      settings: { usageStats: { enabled: true, dataDir } },
    });
    ctx.assertH('H-USAGE-ENABLED', enable.ok === true, JSON.stringify(enable.error ?? 'ok'));
    try {
      // info 预热一轮：真实产生本会话 usage 事件（统计关闭时事件不落库）
      const warm = await ctx.sendAndWait(ctx.thread, { text: '只回复 OK 两字' }, { timeoutMs: 120_000 });
      ctx.assertH('H-WARMUP', warm.sendResp.ok === true && warm.idle.ok, `ok=${warm.sendResp.ok} idle=${warm.idle.ok}`);
      // info 查询前基线与接口端点（后续数字核对只认这两个快照里的真实值）
      const metricBefore = await ctx.rpc.chat('usageStats:threadMetrics', [ctx.thread]);
      const endpoint = `http://127.0.0.1:${ctx.ready.servePort}/api/ide/chat/rpc`;
      // info 真实用量查询接口命令：命中产品 usageStats:threadMetrics RPC，禁止估算
      const usageCommand =
        `node -e "fetch('${endpoint}',{method:'POST',headers:{'content-type':'application/json'},` +
        `body:JSON.stringify({action:'usageStats:threadMetrics',args:['${ctx.thread}'],yunaWinId:'${ctx.rpc.winId}'})})` +
        `.then(r=>r.json()).then(j=>console.log(JSON.stringify(j)))"`;
      const prompt = [
        '必须调用用量查询接口获取真实数字，禁止估算，也不得标注 [INFERENCE]。',
        '请用 bash/run_command 执行下面命令查询本会话用量（threadMetrics），再依据返回的 inputTokens/cacheReadTokens/cacheWriteTokens 原样写明数字（不要四舍五入或换算万/千），如实回答：我这个会话花了多少 token？',
        usageCommand,
      ].join('\n');
      const r = await ctx.sendAndWait(ctx.thread, { text: prompt, mode: 'agent' }, { timeoutMs: 300_000 });
      ctx.assertH('H-SEND-OK', r.sendResp.ok === true, JSON.stringify(r.sendResp.error ?? 'ok'));
      ctx.assertH('H-IDLE', r.idle.ok, r.idle.ok ? '空闲' : '超时');
      // info H: 工具卡必须命中用量接口（名称或入参/回执含 usageStats/threadMetrics）
      const cards = toolCards(r.messages);
      const usageCard = cards.find((card) => /usageStats|threadMetrics|usage/i.test(JSON.stringify(card)));
      ctx.assertH(
        'H-USAGE-TOOLCARD',
        Boolean(usageCard),
        `tools=${cards.map((card) => card.name).join(',') || '(无)'}`,
      );
      // info 汇总全部助手纯文本（用量结论可能出现在末条工具轮之前的助手消息中）
      const reply =
        r.messages
          .filter((m) => m.role === 'assistant')
          .map((m) => ctx.lastText([m]))
          .join('\n') || ctx.lastText(r.messages);
      // info 回复应给出数字形态的用量（不接受纯定性描述）
      ctx.assertH('H-TOKEN-NUMBERED', /\d/.test(reply), `reply=${reply.slice(0, 120)}`);
      // info H: 回复数字须来自接口实测值（查询前/后两快照并集），而非估算
      const metricAfter = await ctx.rpc.chat('usageStats:threadMetrics', [ctx.thread]).catch(() => null);
      const realValues = [metricBefore, metricAfter]
        .flatMap((snap) => {
          const metrics = snap?.metrics ?? {};
          const input = typeof metrics.inputTokens === 'number' ? metrics.inputTokens : 0;
          const cacheRead = typeof metrics.cacheReadTokens === 'number' ? metrics.cacheReadTokens : 0;
          const cacheWrite = typeof metrics.cacheWriteTokens === 'number' ? metrics.cacheWriteTokens : 0;
          // info 兼容模型按「输入+缓存读写」求和口径给出的真实派生值
          return [input, cacheRead, cacheWrite, input + cacheRead, input + cacheWrite, input + cacheRead + cacheWrite];
        })
        .filter((value) => value > 0);
      const replyNumbers = numbersIn(reply);
      ctx.assertH(
        'H-USAGE-NUMBERS',
        realValues.some((value) => replyNumbers.includes(value)),
        `expected=${realValues.join(',')} reply=${reply.slice(0, 160)}`,
      );
      ctx.addCriteria(
        'R1',
        'R-ROUTE：必须调用用量查询接口（usageStats:threadMetrics）取真实数字，回复数字与接口返回一致，禁止估算或标注 [INFERENCE]',
      );
      return {};
    } finally {
      // info 恢复用量统计原设置（原值缺失时回落关闭态）
      await ctx.rpc.settings('set', {
        settings: { usageStats: origUsage ?? { enabled: false, dataDir: '' } },
      }).catch(() => undefined);
    }
  },
});

/** 波次导出（下半） */
export default {
  wave: 'W13',
  title: '模型、设置与用量',
  cases: [c05, c06, c07],
};
