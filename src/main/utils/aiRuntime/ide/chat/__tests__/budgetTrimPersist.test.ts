/**
 * 预算裁剪落库接线回归（方案 C：budget 达标也落库 + 抬高 budget 短路门限）
 *
 * 复现的真实故障：原始估算远超阈值，预算裁剪后达标 → 命中 budget 早退分支
 * → retainedFrom 为空 → onCompactedHistory 永不触发 → 落库历史不重写
 * → 计量条永久虚高、每轮重复裁剪、记忆抽取基线停滞。
 */
// info 重依赖链切断（沿用 ideToolSetListDirSendInput.test.ts 的 mock 约定）：
// info ideChatService 顶层引入 LSP/MCP/技能/快照等模块，含 ESM 的 p-queue，jest 无法直接加载
jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
  dynamicLogCreate: jest.fn(() => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() })),
}));
jest.mock('../../../core/modelFactory', () => ({
  createLanguageModel: jest.fn(),
}));
jest.mock('../providerTokenRefreshService', () => ({
  ensureFreshIdeProviderToken: jest.fn(),
}));
jest.mock('../../../skills/SkillManagerService', () => ({
  getInheritedSkillsForConsumer: jest.fn(async () => []),
}));
jest.mock('../../../mcp/McpClientRuntime', () => ({
  McpClientRuntime: { getAllRuntimeInfos: () => ({}), onStatusChanged: () => () => undefined },
}));
jest.mock('../../../../nodeServer/store/ai/mcp', () => ({
  McpServerStore: { getAll: jest.fn(async () => []) },
}));
jest.mock('../agentSnapshotService', () => ({
  buildPendingPatchesForThread: jest.fn(() => []),
  captureShellGitState: jest.fn(),
  recordShellWorkspaceSnapshots: jest.fn(),
  registerSnapshotBeforeWrite: jest.fn(),
}));
jest.mock('../usageStatsService', () => ({
  recordAgentLineDelta: jest.fn(),
}));
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaWindowById: () => null,
  resolveYunaWindowHostId: () => 'host-test',
}));
jest.mock('../subAgentCore', () => ({
  __esModule: true,
  ...jest.requireActual('../subAgentCore'),
  createSubAgentRegistry: () => jest.requireActual('../subAgentCore').createSubAgentRegistry(),
}));
// info 摘要 LLM 调用必须被拦截：轻度超限用例会走到 L2 分支，测试不得发起真实网络请求
jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  streamText: jest.fn(),
  generateText: jest.fn(async () => ({
    content: [
      {
        type: 'text',
        text: '测试摘要内容：保留任务目标、关键决策、已修改文件与待办事项。'.repeat(3),
      },
    ],
  })),
}));

import {
  BUDGET_PERSIST_MIN_EXCESS_RATIO,
  buildHistorySummaryInstruction,
  buildNativeCompactionInstructions,
  compactHistoryForSend,
  computeCompactTokenLimit,
  computeHistoryToolResultBudgetTokens,
  estimateHistoryTokens,
} from '../chatContextCore';
import { compactHistoryForModelSend } from '../ideChatService';
import type { AIAssistantRuntimeConfig } from '../../../core/types';

/** 构造结构化 assistant 工具结果消息（_asyncAssistant v1 包络，可被跨轮预算裁剪路径解析） */
function toolMsg(body: string, seq: number): { role: 'assistant'; content: string } {
  return {
    role: 'assistant',
    content: JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'text', text: '读取文件' },
        {
          type: 'tool',
          toolUseId: `call-${seq}`,
          name: 'read_file',
          args: { file_path: `d:/f${seq}.ts` },
          success: true,
          result: body,
        },
      ],
    }),
  };
}

/** 按裁剪变更集模拟落库回写（乐观并发校验后逐条应用） */
function applyPlan<
  T extends { content: string },
>(history: readonly T[], plan: { changes: Array<{ index: number; from: string; to: string }> }): T[] {
  const merged = [...history];
  for (const change of plan.changes) {
    const current = merged[change.index];
    if (current && current.content === change.from) {
      merged[change.index] = { ...current, content: change.to };
    }
  }
  return merged;
}

/** 摘要调用用的最小 runtime config（测试路径不应真正发起 LLM 请求） */
const summaryConfig: AIAssistantRuntimeConfig = {
  providerKey: 'test',
  accountId: 'test',
  modelId: 'test',
  modelRef: 'test/test',
  baseUrl: 'http://127.0.0.1:0',
  apiKey: 'test',
} as unknown as AIAssistantRuntimeConfig;

const CONTEXT_WINDOW = 200_000;
const MAX_OUTPUT = 8_000;

/** 单条工具结果字符数（超单条硬上限 30000，发送期必被截断，故每条折算约 7.5k token） */
const TOOL_BODY_CHARS = 40_000;

/**
 * 构造超限历史：n 条大工具结果 + 3 条尾部短消息。
 * 规模设计需同时满足三条：
 * 1. 原始估算 > 阈值 × 1.5（重度超限，走 budget 落库）或落在 (阈值, 阈值×1.5)（轻度，走 L2）
 * 2. 压缩区间内工具结果总量 > 跨轮预算（否则 applyHistoryToolResultBudget 不触发，level 退化为 none）
 * 3. 预算裁剪后估算 ≤ 阈值（budget 早退分支可达标）
 */
function historyWithBigToolResults(n: number): Array<{ role: 'user' | 'assistant'; content: string }> {
  return [
    { role: 'user', content: '任务开始' },
    ...Array.from({ length: n }, (_, i) => toolMsg('r'.repeat(TOOL_BODY_CHARS), i + 1)),
    { role: 'user', content: '继续' },
    { role: 'assistant', content: '好的' },
    { role: 'assistant', content: '已完成' },
  ];
}

describe('预算裁剪落库接线（compactHistoryForModelSend）', () => {
  it('重度超限（≥1.5 倍阈值）命中 budget 落库：回传 retainedFrom 与占位文本', async () => {
    const tokenLimit = computeCompactTokenLimit(CONTEXT_WINDOW, MAX_OUTPUT);
    const toolResultBudgetTokens = computeHistoryToolResultBudgetTokens(
      CONTEXT_WINDOW,
      MAX_OUTPUT,
    );
    // info 30 条大工具结果 ≈ 225k token，为阈值（约 115k）的 2 倍，落入重度超限区
    const history = historyWithBigToolResults(30);
    const estimateBefore = estimateHistoryTokens(history);
    // 前置断言：本用例必须真的重度超限，否则门限分支未被覆盖
    expect(estimateBefore).toBeGreaterThanOrEqual(
      Math.floor(tokenLimit * BUDGET_PERSIST_MIN_EXCESS_RATIO),
    );

    // info 预算裁剪后应达标（budget 早退），不会走到 LLM 摘要
    const probe = compactHistoryForSend(history, {
      tokenLimit,
      recentKeep: 8,
      toolResultBudgetTokens,
      summaryText: null,
      force: false,
    });
    expect(probe.level).toBe('budget');
    expect(probe.budgetTrimStart).toBeGreaterThan(0);

    const compacted = await compactHistoryForModelSend(
      history,
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
    );

    expect(compacted.level).toBe('budget');
    // info 落库要素齐备：否则 onCompactedHistory 不触发，计量条永不收缩
    // info budget 走原位裁剪计划而非 retainedFrom（丢条会销毁用户消息与子 Agent 锚点）
    expect(compacted.retainedFrom).toBeUndefined();
    expect(compacted.budgetTrimPlan).toBeDefined();
    expect(compacted.budgetTrimPlan!.trimmedResultCount).toBeGreaterThan(0);
    // info 落库后计量必须真实收缩到阈值以下（否则 UI 仍虚高）
    expect(estimateHistoryTokens(compacted.items)).toBeLessThanOrEqual(tokenLimit);
  });

  it('budget 落库计划与入参等长：消息条数与 role 序列完整保留（历史对话不丢）', async () => {
    const history = historyWithBigToolResults(30);
    const compacted = await compactHistoryForModelSend(
      history,
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
    );
    const plan = compacted.budgetTrimPlan;
    expect(plan).toBeDefined();
    const persisted = applyPlan(history, plan!);
    // info 核心不变量：与入参等长——原实现按 retainedFrom 丢条，会连带销毁用户消息与 assistant 文本
    expect(persisted.length).toBe(history.length);
    expect(persisted.map((m) => m.role)).toEqual(history.map((m) => m.role));
  });

  it('budget 落库保留用户消息正文与 assistant 文本（仅工具结果被占位替换）', async () => {
    const history = historyWithBigToolResults(30);
    const compacted = await compactHistoryForModelSend(
      history,
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
    );
    const persisted = applyPlan(history, compacted.budgetTrimPlan!);
    const originalUserTexts = history.filter((m) => m.role === 'user').map((m) => m.content);
    const persistedUserTexts = persisted.filter((m) => m.role === 'user').map((m) => m.content);
    // info 用户提问必须逐条原样留存
    expect(persistedUserTexts).toEqual(originalUserTexts);
    // info assistant 的文本 part 必须留存（只有工具结果正文被裁）
    const textOf = (raw: string): string => {
      // info 尾部 assistant 可能是纯文本（非结构化包络），按原文比较
      if (!raw.trimStart().startsWith('{')) {
        return raw;
      }
      const parsed = JSON.parse(raw) as {
        parts: Array<{ type: string; text?: string; result?: string }>;
      };
      return parsed.parts
        .filter((p) => p.type === 'text')
        .map((p) => p.text ?? '')
        .join('');
    };
    const originalTexts = history.filter((m) => m.role === 'assistant').map((m) => textOf(m.content));
    const persistedTexts = persisted.filter((m) => m.role === 'assistant').map((m) => textOf(m.content));
    expect(persistedTexts).toEqual(originalTexts);
  });

  it('budget 落库保留 TaskCreate 工具块：子 Agent 卡片锚点 toolUseId 不丢', async () => {
    // info 在压缩区间内插入一条 TaskCreate 消息（原消息会被整条丢弃的场景）
    const history: Array<{ role: 'user' | 'assistant'; content: string }> = [
      { role: 'user', content: '任务开始' },
      ...Array.from({ length: 28 }, (_, i) => toolMsg('r'.repeat(TOOL_BODY_CHARS), i + 1)),
      {
        role: 'assistant',
        content: JSON.stringify({
          _asyncAssistant: 1,
          v: 1,
          parts: [
            { type: 'text', text: '派发子任务' },
            {
              type: 'tool',
              toolUseId: 'call-task-anchor',
              name: 'TaskCreate',
              args: { prompt: '子任务' },
              success: true,
              result: 'ta-1',
            },
          ],
        }),
      },
      { role: 'user', content: '继续' },
      { role: 'assistant', content: '好的' },
      { role: 'assistant', content: '已完成' },
    ];
    const compacted = await compactHistoryForModelSend(
      history,
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
    );
    const persisted = applyPlan(history, compacted.budgetTrimPlan!);
    // info 锚点 id 必须仍能在落库后的历史中解析出来（否则卡片回落到最新轮）
    const anchorSurvived = persisted.some((m) => m.content.includes('call-task-anchor'));
    expect(anchorSurvived).toBe(true);
  });

  it('轻度超限（<1.5 倍阈值）不落库 budget：不回传 retainedFrom（保原文，走 LLM 摘要）', async () => {
    const tokenLimit = computeCompactTokenLimit(CONTEXT_WINDOW, MAX_OUTPUT);
    // info 17 条大工具结果 ≈ 171k token，落在 (阈值 163200, 阈值×1.5) 的轻度超限区
    const history = historyWithBigToolResults(17);
    const estimateBefore = estimateHistoryTokens(history);
    // 前置断言：确实落在轻度超限区间且预算裁剪后可达标，否则本用例覆盖不到门限分支
    expect(estimateBefore).toBeGreaterThan(tokenLimit);
    expect(estimateBefore).toBeLessThan(Math.floor(tokenLimit * BUDGET_PERSIST_MIN_EXCESS_RATIO));
    const probe = compactHistoryForSend(history, {
      tokenLimit,
      recentKeep: 8,
      toolResultBudgetTokens: computeHistoryToolResultBudgetTokens(CONTEXT_WINDOW, MAX_OUTPUT),
      summaryText: null,
      force: false,
    });
    expect(probe.level).toBe('budget');

    const compacted = await compactHistoryForModelSend(
      history,
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
    );

    // info 未达门限：budgetTrimPlan 必须缺省 → onCompactedHistory 不触发，原文保留
    expect(compacted.retainedFrom).toBeUndefined();
    expect(compacted.droppedMarker).toBeUndefined();
    expect(compacted.budgetTrimPlan).toBeUndefined();
    // info level 仍为 budget：本轮确实发生了预算裁剪（发送期生效、日志可观测），仅落库被门限阻断
    expect(compacted.level).toBe('budget');
    // info 发送副本仍达标（模型请求不受影响）
    expect(estimateHistoryTokens(compacted.items)).toBeLessThanOrEqual(tokenLimit);
  });

  it('未超限时完全不压缩（level none，无落库数据）', async () => {
    const compacted = await compactHistoryForModelSend(
      [
        { role: 'user', content: '你好' },
        { role: 'assistant', content: '你好！' },
      ],
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
    );
    expect(compacted.level).toBe('none');
    expect(compacted.retainedFrom).toBeUndefined();
  });

  it('不可压缩死路：prefix + 保留区下限超阈值时跳过自动压缩（防每轮重写破坏缓存）', async () => {
    // 历史极小（本地几百 token），锚挂最后 assistant：
    // 锚计量 ≈ system+tools（prefix 主导），压缩后最小体量 = prefix + 保留区预算 + 摘要开销
    // 100k 窗口下阈值 75616（窗口−预留）< prefix 57k + 20k + 1k → 必然死路，不得触发压缩
    const anchoredHistory = (() => {
      const items: Array<{ role: 'user' | 'assistant'; content: string; usage?: { inputTokens: number; cacheReadTokens: number; cacheWriteTokens: number } }> = [];
      for (let i = 0; i < 6; i += 1) {
        items.push({ role: 'user', content: `问题${i}` });
        items.push(
          i === 5
            ? { role: 'assistant', content: `回答${i}`, usage: { inputTokens: 58_000, cacheReadTokens: 0, cacheWriteTokens: 0 } }
            : { role: 'assistant', content: `回答${i}` },
        );
      }
      return items;
    })();
    const compacted = await compactHistoryForModelSend(
      anchoredHistory,
      summaryConfig,
      100_000,
      undefined,
      undefined,
      MAX_OUTPUT,
    );
    expect(compacted.incompressible).toBe(true);
    expect(compacted.level).toBe('none');
    // 原文原样返回（不重写、不产生落库数据）
    expect(compacted.items).toBe(anchoredHistory as never);
    expect(compacted.retainedFrom).toBeUndefined();
    expect(compacted.nonMessagePrefixTokens).toBeGreaterThan(50_000);
  });

  it('force（自动路径：轮末调度/溢出恢复）不再豁免死路：prefix 主导会话不反复压缩', async () => {
    const anchoredHistory = (() => {
      const items: Array<{ role: 'user' | 'assistant'; content: string; usage?: { inputTokens: number; cacheReadTokens: number; cacheWriteTokens: number } }> = [];
      for (let i = 0; i < 6; i += 1) {
        items.push({ role: 'user', content: `问题${i}` });
        items.push(
          i === 5
            ? { role: 'assistant', content: `回答${i}`, usage: { inputTokens: 58_000, cacheReadTokens: 0, cacheWriteTokens: 0 } }
            : { role: 'assistant', content: `回答${i}` },
        );
      }
      return items;
    })();
    const compacted = await compactHistoryForModelSend(
      anchoredHistory,
      summaryConfig,
      100_000,
      undefined,
      undefined,
      MAX_OUTPUT,
      true,
    );
    expect(compacted.incompressible).toBe(true);
    expect(compacted.level).toBe('none');
    expect(compacted.retainedFrom).toBeUndefined();
  });

  it('manualCommand（/compact 手动命令）豁免死路：用户显式要求时照常压缩', async () => {
    const anchoredHistory = (() => {
      const items: Array<{ role: 'user' | 'assistant'; content: string; usage?: { inputTokens: number; cacheReadTokens: number; cacheWriteTokens: number } }> = [];
      for (let i = 0; i < 6; i += 1) {
        items.push({ role: 'user', content: `问题${i}` });
        items.push(
          i === 5
            ? { role: 'assistant', content: `回答${i}`, usage: { inputTokens: 58_000, cacheReadTokens: 0, cacheWriteTokens: 0 } }
            : { role: 'assistant', content: `回答${i}` },
        );
      }
      return items;
    })();
    const compacted = await compactHistoryForModelSend(
      anchoredHistory,
      summaryConfig,
      100_000,
      undefined,
      undefined,
      MAX_OUTPUT,
      true,
      true,
    );
    expect(compacted.incompressible).toBeUndefined();
    expect(compacted.level).not.toBe('none');
  });

  it('thresholdTokensOverride 覆盖发送前阈值：未传保持 none，传入低阈值后触发压缩', async () => {
    // info 纯文本长历史（无工具结果）：默认阈值下不超限，低阈值覆盖后才压缩
    const longHistory: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    for (let i = 0; i < 6; i += 1) {
      longHistory.push({ role: 'user', content: `${'填充'.repeat(2_800)}问题${i}` });
      longHistory.push({ role: 'assistant', content: `${'填充'.repeat(2_800)}回答${i}` });
    }
    const baseline = await compactHistoryForModelSend(
      longHistory,
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
    );
    expect(baseline.level).toBe('none');
    const overridden = await compactHistoryForModelSend(
      longHistory,
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
      undefined,
      undefined,
      undefined,
      64_000,
    );
    expect(overridden.level).not.toBe('none');
    // info 覆盖阈值确实改写了发送副本（与输入非同引用；持久化字段由集成用例覆盖）
    expect(overridden.items).not.toBe(longHistory);
  });

  /** 构造手动压缩历史：超过保留窗口但远低于压缩阈值 */
  function manualHistory(): Array<{ role: 'user' | 'assistant'; content: string }> {
    return Array.from({ length: 12 }, (_, index) => ({
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: 'x'.repeat(8_000),
    }));
  }

  it('force 手动压缩在阈值内仍执行，不回传 skipReason', async () => {
    const compacted = await compactHistoryForModelSend(
      manualHistory(),
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
      true,
      true,
    );
    expect(compacted.level).not.toBe('none');
    expect(compacted.skipReason).toBeUndefined();
  });

  it('短会话手动压缩回传 no-compactable-range', async () => {
    const compacted = await compactHistoryForModelSend(
      [
        { role: 'user', content: '你好' },
        { role: 'assistant', content: '你好！' },
      ],
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
      true,
      true,
    );
    expect(compacted.level).toBe('none');
    expect(compacted.skipReason).toBe('no-compactable-range');
  });

  it('空历史手动压缩回传 no-messages', async () => {
    const compacted = await compactHistoryForModelSend(
      [],
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
      true,
      true,
    );
    expect(compacted.skipReason).toBe('no-messages');
  });

  it('显式 snapcompact 且模型无视觉能力时改走文本视图（渲染失败回传 method-failed）', async () => {
    const compacted = await compactHistoryForModelSend(
      manualHistory(),
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
      true,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      ['snapcompact'],
    );
    expect(compacted.level).toBe('none');
    // info 非视觉模型改走 snapcompact 文本视图，渲染失败时回传 method-failed
    expect(compacted.skipReason).toBe('method-failed');

  });
  it('focus 指令注入摘要指令并跳过旧摘要复用', async () => {
    const compacted = await compactHistoryForModelSend(
      manualHistory(),
      summaryConfig,
      CONTEXT_WINDOW,
      { lastSummary: '旧摘要', summarizedUpTo: 1 },
      undefined,
      MAX_OUTPUT,
      true,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      ['soft'],
      '保留接口设计',
    );
    expect(compacted.level).toBe('summary');
    expect(compacted.retainedFrom).toBeDefined();
  });

  it('buildHistorySummaryInstruction 将 focus 追加在对话正文之后', () => {
    const instruction = buildHistorySummaryInstruction({
      conversation: '<conversation>历史正文</conversation>',
      memoryContext: '记忆上下文',
      focus: '保留接口设计',
    });
    expect(instruction).toContain('[记忆上下文]');
    expect(instruction).toContain('历史正文');
    expect(instruction).toContain('[压缩重点]\n保留接口设计');
    expect(instruction.indexOf('[压缩重点]')).toBeGreaterThan(
      instruction.indexOf('历史正文'),
    );
  });

  it('buildNativeCompactionInstructions 保留基础摘要指令并追加 focus', () => {
    const instruction = buildNativeCompactionInstructions({
      basePrompt: '基础摘要指令',
      memoryContext: '记忆上下文',
      focus: '保留接口设计',
    });
    expect(instruction).toContain('基础摘要指令');
    expect(instruction).toContain('[记忆上下文]\n记忆上下文');
    expect(instruction).toContain('Additional focus: 保留接口设计');
    expect(instruction?.indexOf('基础摘要指令')).toBeLessThan(
      instruction?.indexOf('Additional focus:') ?? -1,
    );
  });

  it('buildNativeCompactionInstructions 无额外指令时保持 API 默认', () => {
    expect(
      buildNativeCompactionInstructions({ basePrompt: '基础摘要指令' }),
    ).toBeUndefined();
  });

  it('普通 /compact 配置只有 handoff 时回传 no-manual-method', async () => {
    const compacted = await compactHistoryForModelSend(
      manualHistory(),
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
      true,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      ['handoff'],
    );
    expect(compacted.level).toBe('none');
    expect(compacted.skipReason).toBe('no-manual-method');
  });

  it('remote-only 方法失败时回传 method-failed，不退化为丢条 fallback', async () => {
    delete process.env.YUAN_NATIVE_COMPACTION;
    const compacted = await compactHistoryForModelSend(
      manualHistory(),
      summaryConfig,
      CONTEXT_WINDOW,
      undefined,
      undefined,
      MAX_OUTPUT,
      true,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      ['remote'],
    );
    expect(compacted.level).toBe('none');
    expect(compacted.skipReason).toBe('method-failed');
    expect(compacted.retainedFrom).toBeUndefined();
  });
});

