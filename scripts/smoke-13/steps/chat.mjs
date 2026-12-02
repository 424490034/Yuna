// 13 步升级冒烟：步骤 2/3/11/12 首轮、流式、压缩、长会话
import { waitForCompaction } from '../lib/chat.mjs';
import { StepSkip } from '../lib/types.mjs';
import { evaluate } from '../lib/cdp.mjs';
import { sleep } from '../lib/util.mjs';

/** 步骤 2 首轮对话 */
export const firstRoundStep = {
  id: 2,
  name: '首轮',
  async run(ctx) {
    // 首轮回复
    const result = await ctx.send('[SMOKE:FIRST] 只回复 SMOKE13-FIRST-OK，不要调用工具。');
    if (!result.text.includes('SMOKE13-FIRST-OK')) {
      throw new Error(`首轮回复缺少标记: ${result.text.slice(0, 160)}`);
    }
    return { summary: `首轮回复正常: ${result.text.slice(0, 80)}` };
  },
};

/** 步骤 3 流式输出 */
export const streamingStep = {
  id: 3,
  name: '流式',
  async run(ctx) {
    // 消息文本采样长度
    const messageSamples = [];
    // DOM 文本采样长度
    const domSamples = [];
    // 采样开关
    let sampling = true;
    // DOM 采样任务
    const sampler = (async () => {
      while (sampling) {
        // 消息区文本长度（流式渲染期间持续增长）
        const length = await evaluate(
          ctx.runtime.cdp,
          'document.querySelector(".ref-messages")?.textContent?.length ?? 0',
          3_000,
        ).catch(() => 0);
        domSamples.push(typeof length === 'number' ? length : 0);
        await sleep(150);
      }
    })();
    let result;
    try {
      // 流式回复
      result = await ctx.send('[SMOKE:STREAM] 请分段输出流式文本，最后以 SMOKE13-STREAM-END 结束。', {
        onSample: (text) => messageSamples.push(text.length),
        timeoutMs: 120_000,
      });
    } finally {
      sampling = false;
      await sampler;
    }
    if (!result.text.includes('SMOKE13-STREAM-END')) {
      throw new Error(`流式回复缺少结束标记: ${result.text.slice(0, 160)}`);
    }
    // 有效消息采样（忽略空文本）
    const positiveMessages = messageSamples.filter((length) => length > 0);
    // 有效 DOM 采样（忽略读取失败时的 0）
    const positiveDom = domSamples.filter((length) => length > 0);
    // 消息采样不同长度数
    const messageDistinct = new Set(positiveMessages).size;
    // DOM 采样不同长度数
    const domDistinct = new Set(positiveDom).size;
    if (messageDistinct < 2 && domDistinct < 2) {
      const totalDom = domSamples[domSamples.length - 1] ?? 0;
      if (totalDom === 0) {
        throw new StepSkip('聊天面板未挂载会话，无法观察增量；已校验结束标记', [
          '在 IDE 助手面板手动发送一条流式消息并观察逐字输出',
        ]);
      }
      throw new Error(
        `未观测到流式增量: messageSamples=${messageSamples.join(',')} domSamples=${domSamples.join(',')}`,
      );
    }
    return {
      summary: `流式增量可观测: messageDistinct=${messageDistinct} domDistinct=${domDistinct}`,
    };
  },
};

/** 步骤 11 上下文压缩 */
export const compactionStep = {
  id: 11,
  name: '压缩',
  async run(ctx) {
    // 上下文填充文本
    const filler = '升级冒烟上下文填充，用于触发压缩。'.repeat(1_500);
    for (let round = 1; round <= 3; round += 1) {
      // 填充轮回复
      const filled = await ctx.send(`[SMOKE:COMPACT] 第 ${round} 轮填充：${filler}\n只回复 SMOKE13-COMPACT-OK。`, {
        timeoutMs: 120_000,
      });
      if (!filled.text.includes('SMOKE13-COMPACT-OK')) {
        throw new Error(`第 ${round} 轮填充回复异常: ${filled.text.slice(0, 120)}`);
      }
    }
    // 显式压缩（直接发送，避免压缩重排消息导致等待切片失效）
    const compactSent = await ctx.rpc.chat('chat:send', [
      {
        threadId: ctx.threadId,
        text: '/compact',
        mode: 'agent',
        modelId: ctx.modelId,
        streamNonce: `smoke13-compact-${Date.now()}`,
      },
    ]);
    if (compactSent?.ok !== true) {
      throw new Error(`/compact 发送失败: ${JSON.stringify(compactSent).slice(0, 200)}`);
    }
    // 等待压缩标记
    const messages = await waitForCompaction(ctx.rpc, ctx.threadId, 120_000);
    await sleep(1_000);
    // 压缩后可用性
    const after = await ctx.send('压缩后只回复 SMOKE13-OK。', { timeoutMs: 120_000 });
    if (!after.text.trim()) {
      throw new Error('压缩后会话无回复');
    }
    return {
      summary: `压缩标记已落盘，压缩后会话可用（消息 ${messages.length} 条）`,
    };
  },
};

/** 步骤 12 长会话多轮 */
export const longSessionStep = {
  id: 12,
  name: '长会话',
  async run(ctx) {
    // 已完成轮次
    const replies = [];
    for (let round = 1; round <= 6; round += 1) {
      // 单轮回复
      const result = await ctx.send(`[SMOKE:LONG] ROUND:${round} 第 ${round} 轮长会话，只回复本轮标记。`, {
        timeoutMs: 120_000,
      });
      if (!result.text.includes(`SMOKE13-ROUND-${round}-OK`)) {
        throw new Error(`第 ${round} 轮回复缺少标记: ${result.text.slice(0, 120)}`);
      }
      replies.push(result.text.trim());
    }
    // 线程消息总数
    const messages = await ctx.rpc.chat('threads:messages', [ctx.threadId]);
    const total = Array.isArray(messages?.messages) ? messages.messages.length : 0;
    if (total < 12) {
      throw new Error(`长会话消息数异常: ${total}`);
    }
    return { summary: `6 轮长会话完成，线程消息 ${total} 条` };
  },
};
