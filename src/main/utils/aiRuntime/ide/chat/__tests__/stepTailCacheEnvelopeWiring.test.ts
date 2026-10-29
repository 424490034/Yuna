/**
 * @jest-environment node
 */
// info 轮内 step 请求尾部重复缺陷回归（实机 wire dump：本轮 user 消息呈现一条消息两个相同 text part）：
// info 根因 = Anthropic 缓存断点信封（providerOptions.anthropic.cacheControl）使 step 消息与
// info 条目账本源（断点前基线）按 JSON 字节比对失配，尾部合并把「已入账的当前轮 user 消息」
// info 误判为轮内新增而重复追加，provider 侧相邻同角色合并即呈现为重复 text part（token 翻倍）。
// info 修复口径 = finalizeStepMessages 在派生 step 请求前剥离 legacy 消息的断点信封；
// info 断点仍由 withRollingCacheBreakpoints 在派生结果上统一重挂（最终 wire 断点位置不变）。
// info ideChatService 顶层依赖无法在 jest 直接加载：机制复现走纯函数（sendPathWiring 真实派生），
// info 接线断言走源码契约（既有范式，同 costGateWiring.test.ts）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ModelMessage } from 'ai';
import {
  buildStepRequestMessages,
  initEntryLedger,
  projectMessageContent,
} from '../contextEntries/sendPathWiring';

// info ideChatService 源码（接线契约断言数据源）
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

/** 取源码中 anchor 首次出现的下标（缺失时报 -1 便于定位） */
function indexOfOrThrow(anchor: string): number {
  const index = chatServiceSource.indexOf(anchor);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

/** 构造含轮次上下文快照增强形态的基线消息（末条 user 携带增强内容，与实机 wire dump 同构） */
function buildBaselineMessages(): ModelMessage[] {
  return [
    { role: 'user', content: 'T1：用一句话回答 1+1 等于几。\n\n---\n\n【本轮上下文快照】\n\nGIT快照' },
    { role: 'assistant', content: '2。' },
    { role: 'user', content: 'T2：再回答 2+2 等于几。\n\n---\n\n【本轮上下文快照】\n\nGIT快照' },
  ];
}

/** 为指定下标消息挂 Anthropic 缓存断点信封（模拟 applyAnthropicCacheBreakpoints 产物形态） */
function withCacheBreakpointEnvelope(
  messages: readonly ModelMessage[],
  indexes: readonly number[],
): ModelMessage[] {
  return messages.map((message, index) =>
    indexes.includes(index)
      ? {
          ...message,
          providerOptions: {
            ...message.providerOptions,
            anthropic: { ...message.providerOptions?.anthropic, cacheControl: { type: 'ephemeral' } },
          },
        }
      : message,
  );
}

/** 断点信封剥离的测试侧实现（行为断言用；ideChatService 侧接线由下方契约断言绑定） */
function stripCacheBreakpointEnvelopeForTest(
  messages: readonly ModelMessage[],
): ModelMessage[] {
  return messages.map((message) => {
    const providerOptions = message.providerOptions;
    const anthropic = providerOptions?.anthropic;
    // info 无断点标记的消息零拷贝直通
    if (!anthropic || !('cacheControl' in anthropic)) {
      return message;
    }
    const nextAnthropic = { ...anthropic };
    delete nextAnthropic.cacheControl;
    const rest = { ...providerOptions };
    // info 其余 anthropic 键仍在：保留信封仅摘除断点标记
    if (Object.keys(nextAnthropic).length > 0) {
      return { ...message, providerOptions: { ...rest, anthropic: nextAnthropic } };
    }
    delete rest.anthropic;
    // info 信封仅承载断点标记：清空后整体移除 providerOptions（还原账本基线字节形态）
    if (Object.keys(rest).length > 0) {
      return { ...message, providerOptions: rest };
    }
    const clone = { ...message } as Record<string, unknown>;
    delete clone.providerOptions;
    return clone as unknown as ModelMessage;
  });
}

/** 取派生消息中正文以指定前缀开头的 user 消息条数 */
function countUserMessagesStartingWith(
  messages: readonly ModelMessage[],
  prefix: string,
): number {
  return messages.filter(
    (message) => message.role === 'user' && projectMessageContent(message).startsWith(prefix),
  ).length;
}

describe('机制复现：断点信封使条目派生误判尾部重复', () => {
  it('带断点信封的 step 消息按 JSON 比对失配，当前轮 user 被重复追加为尾部', () => {
    const baseline = buildBaselineMessages();
    const entries = initEntryLedger(baseline, 1000);
    // info 尾部断点挂在当前轮 user 消息上（selectCacheBreakpointIndexes 尾部候选语义）
    const legacy = withCacheBreakpointEnvelope(baseline, [baseline.length - 1]);
    const derived = buildStepRequestMessages({ mode: 'entry', entries, legacyMessages: legacy });
    // info 复现断言：当前轮 user 正文出现两次（provider 合并即 dump 的一条消息两个相同 text part）
    expect(countUserMessagesStartingWith(derived, 'T2：')).toBe(2);
  });
});

describe('修复语义：剥离断点信封后派生无重复', () => {
  it('剥离后 step 消息与账本字节同源，每条消息仅一份且顺序不变', () => {
    const baseline = buildBaselineMessages();
    const entries = initEntryLedger(baseline, 1000);
    const legacy = withCacheBreakpointEnvelope(baseline, [0, baseline.length - 1]);
    const derived = buildStepRequestMessages({
      mode: 'entry',
      entries,
      legacyMessages: stripCacheBreakpointEnvelopeForTest(legacy),
    });
    // info 当前轮 user 仅一份（回归断言）
    expect(countUserMessagesStartingWith(derived, 'T2：')).toBe(1);
    // info 历史前缀逐字节稳定：派生序列与账本基线逐条一致
    expect(derived.map(projectMessageContent)).toEqual(baseline.map(projectMessageContent));
    expect(derived.map((message) => message.role)).toEqual(baseline.map((message) => message.role));
  });

  it('剥离仅摘除 cacheControl，保留其余 providerOptions 键（思考签名等不受影响）', () => {
    const message: ModelMessage = {
      role: 'assistant',
      content: '思考后作答',
      providerOptions: {
        anthropic: { signature: 'sig-bytes', cacheControl: { type: 'ephemeral' } },
        yuna: { issuingModel: 'm1' },
      },
    };
    const [stripped] = stripCacheBreakpointEnvelopeForTest([message]);
    const options = stripped.providerOptions as {
      anthropic: Record<string, unknown>;
      yuna?: Record<string, unknown>;
    };
    expect('cacheControl' in options.anthropic).toBe(false);
    expect(options.anthropic.signature).toBe('sig-bytes');
    expect(options.yuna?.issuingModel).toBe('m1');
  });

  it('无断点信封的消息零拷贝直通（非 Anthropic 协议路径零开销）', () => {
    const baseline = buildBaselineMessages();
    expect(stripCacheBreakpointEnvelopeForTest(baseline)).toEqual(baseline);
  });
});

describe('接线契约（finalizeStepMessages 派生前剥离）', () => {
  it('buildStepRequestMessages 入参经断点信封剥离', () => {
    const callIdx = indexOfOrThrow('buildStepRequestMessages({');
    const block = chatServiceSource.slice(callIdx, callIdx + 420);
    expect(block).toContain('legacyMessages: stripCacheBreakpointEnvelope(legacyMessages)');
  });

  it('剥离 helper 就位且仅摘除断点标记（保留其余 anthropic 键）', () => {
    const fnStart = indexOfOrThrow('const stripCacheBreakpointEnvelope = (');
    const block = chatServiceSource.slice(fnStart, fnStart + 1600);
    expect(block).toContain("delete nextAnthropic.cacheControl");
    expect(block).toContain("delete rest.anthropic");
    expect(block).not.toContain('applyAnthropicCacheBreakpoints');
  });

  it('断点重挂仍由 withRollingCacheBreakpoints 承担（剥离不影响最终 wire 断点）', () => {
    const finalizeIdx = indexOfOrThrow(
      'const finalizeStepMessages = (legacyMessages: ModelMessage[]): ModelMessage[] =>',
    );
    const block = chatServiceSource.slice(finalizeIdx, finalizeIdx + 700);
    const wrapIdx = block.indexOf('withRollingCacheBreakpoints(');
    const callIdx = block.indexOf('buildStepRequestMessages({');
    expect(wrapIdx).toBeGreaterThanOrEqual(0);
    expect(callIdx).toBeGreaterThanOrEqual(0);
    // info 外层重挂包裹内层派生：剥离仅作用于派生入参，最终断点由重挂统一计算
    expect(wrapIdx).toBeLessThan(callIdx);
  });
});
