/**
 * @jest-environment node
 */
// info 策略钩子接线测试（T4-T8）：ideChatService 顶层依赖无法在 jest 直接加载，
// info 接线断言走源码契约（既有范式，同 turnErrorUsageWiring.test.ts）；
// info 总线竞速/超时/否决语义由 strategyEventBus.test.ts 与各挂点模块真实单测覆盖
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// info ideChatService 源码（接线契约断言数据源）
const chatServiceSource = readFileSync(join(__dirname, '..', 'ideChatService.ts'), 'utf8');

/** 取源码中 anchor 首次出现的下标（缺失时报 -1 便于定位） */
function indexOfOrThrow(anchor: string): number {
  const index = chatServiceSource.indexOf(anchor);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

describe('策略钩子总线接线（imports）', () => {
  it('引入总线 API 与事件常量（观测 8 类 + 决策 3 类）', () => {
    expect(chatServiceSource).toContain("from '../../core/strategy-events/strategyEventBus'");
    expect(chatServiceSource).toContain('dispatchDecision');
    expect(chatServiceSource).toContain('emitObserve');
    expect(chatServiceSource).toContain('STRATEGY_OBSERVE_TURN_STARTED');
    expect(chatServiceSource).toContain('STRATEGY_OBSERVE_TURN_FINISHED');
    expect(chatServiceSource).toContain('STRATEGY_OBSERVE_SALVAGE_ROUND');
    expect(chatServiceSource).toContain('STRATEGY_OBSERVE_ERROR_CLASSIFIED');
    expect(chatServiceSource).toContain('STRATEGY_OBSERVE_PREFIX_MISS');
    expect(chatServiceSource).toContain('STRATEGY_OBSERVE_CONTINUATION_ROUND');
    expect(chatServiceSource).toContain('STRATEGY_OBSERVE_DIFFICULTY_CLASSIFIED');
    expect(chatServiceSource).toContain('STRATEGY_DECISION_DIFFICULTY');
    expect(chatServiceSource).toContain('STRATEGY_DECISION_CONTINUATION');
    expect(chatServiceSource).toContain('STRATEGY_DECISION_ERROR_CLASSIFICATION');
  });

  it('观测发射不落入流式内环（主流 text-delta 增量分支零 emitObserve）', () => {
    // info 主循环 text-delta 为无块 case（子代理循环为 `case 'text-delta': {` 带块），据此精确定位
    const deltaStart = indexOfOrThrow("case 'text-delta':\n");
    const thinkStart = chatServiceSource.indexOf("case 'think':", deltaStart);
    expect(thinkStart).toBeGreaterThan(deltaStart);
    const deltaBlock = chatServiceSource.slice(deltaStart, thinkStart);
    expect(deltaBlock).not.toContain('emitObserve');
  });
});

describe('T4 观测事件点位', () => {
  it('turn_started：首请求发出前发射（messageId/model/provider）', () => {
    const sendIdx = indexOfOrThrow(
      'let streamResult: StreamTextResult<ToolSet, never> = streamText({',
    );
    const before = chatServiceSource.slice(Math.max(0, sendIdx - 800), sendIdx);
    expect(before).toContain('STRATEGY_OBSERVE_TURN_STARTED');
    expect(before).toContain('messageId');
    expect(before).toContain('model: resolution.config.modelId');
    expect(before).toContain('provider: resolution.config.vendorId');
  });

  it('turn_finished：轮末收口与 chat.turn.end 运行时事件同点发射（durationMs/usage/costUsd/finishReason）', () => {
    const endIdx = indexOfOrThrow("emitRuntimeEvent('chat.turn.end'");
    const after = chatServiceSource.slice(endIdx, endIdx + 1200);
    expect(after).toContain('STRATEGY_OBSERVE_TURN_FINISHED');
    expect(after).toContain('durationMs: turnDurationMs');
    expect(after).toContain('costUsd: turnCost');
    expect(after).toContain('finishReason: summary.finishReason');
  });

  it('salvage_round：抢救轮计数后立即发射（roundIndex/action/ageMs）', () => {
    const roundIdx = indexOfOrThrow('streamSalvageRound += 1;');
    const after = chatServiceSource.slice(roundIdx, roundIdx + 800);
    expect(after).toContain('STRATEGY_OBSERVE_SALVAGE_ROUND');
    expect(after).toContain('roundIndex: streamSalvageRound');
    expect(after).toContain('ageMs: Date.now() - turnStartedAt');
  });

  it('error_classified：畸形分支（drop-tool）发射且 cont 标记续跑', () => {
    const malformedIdx = indexOfOrThrow(
      "pendingMalformedContinueReason = evt.message || evt.code || 'malformed function call';",
    );
    const malformedAfter = chatServiceSource.slice(malformedIdx, malformedIdx + 700);
    expect(malformedAfter).toContain("action: 'drop-tool'");
    expect(malformedAfter).toContain('STRATEGY_OBSERVE_ERROR_CLASSIFIED');
    expect(malformedAfter).toContain('cont: true');
  });

  it('error_classified：salvage 分支与断流续写分支各一处（action=continue）', () => {
    const salvageAssign = chatServiceSource.indexOf(
      "pendingSalvageReason = evt.message || evt.code || 'stream error';",
    );
    expect(salvageAssign).toBeGreaterThanOrEqual(0);
    const salvageAfter = chatServiceSource.slice(salvageAssign, salvageAssign + 700);
    expect(salvageAfter).toContain("action: 'continue'");
    const dropAssign = chatServiceSource.indexOf(
      "pendingStreamDropContinueReason = evt.message || evt.code || 'stream error';",
    );
    expect(dropAssign).toBeGreaterThanOrEqual(0);
    const dropAfter = chatServiceSource.slice(dropAssign, dropAssign + 700);
    expect(dropAfter).toContain("action: 'continue'");
  });

  it('prefix_miss：轮末 cache 观测处按稳定前缀未复用门控发射（fingerprint/cacheReadTokens）', () => {
    const cacheIdx = indexOfOrThrow('observePromptCacheUsage(resolution.config.modelId, cacheReadTokens);');
    const after = chatServiceSource.slice(cacheIdx, cacheIdx + 800);
    expect(after).toContain('STRATEGY_OBSERVE_PREFIX_MISS');
    expect(after).toContain('!frozenTurnPrefix.reused');
    expect(after).toContain('fingerprint: frozenTurnPrefix.prefix.fingerprint');
    expect(after).toContain('cacheReadTokens,');
  });
});

describe('T6 A2 分类决策钩子', () => {
  it('统一判官判定后派发（默认=判官档位），订阅者覆盖生效并观测分类流', () => {
    // info 以统一判官入口调用为锚（判定执行迁移后映射表达式内聚至 autoThinkingCore）
    const dispatchIdx = indexOfOrThrow('const outcome = await classifyAutoThinkingViaJudge({');
    const block = chatServiceSource.slice(dispatchIdx, dispatchIdx + 2400);
    expect(block).toContain('STRATEGY_DECISION_DIFFICULTY');
    expect(block).toContain('level: outcome.level,');
    expect(block).toContain('const level = difficultyDecision.level;');
    expect(block).toContain('STRATEGY_OBSERVE_DIFFICULTY_CLASSIFIED');
    expect(block).toContain('latencyMs: Date.now() - classifyStartedAt');
    expect(block).toContain('fallbackUsed: false');
  });

  it('病态回退路径（全部候选失败回退 high）携带 fallbackUsed=true 观测', () => {
    const fallbackIdx = indexOfOrThrow('fallbackUsed: true');
    const around = chatServiceSource.slice(fallbackIdx - 400, fallbackIdx + 200);
    expect(around).toContain("level: 'high'");
    expect(around).toContain("return 'high';");
  });
});

describe('T7 A3 续跑决策钩子', () => {
  it('续跑预算检查处派发，合规否决（shouldContinue=false）中断续跑并观测每轮', () => {
    const loopIdx = indexOfOrThrow('continuationCount < IDE_CHAT_CONTINUATION_MAX');
    const block = chatServiceSource.slice(loopIdx, loopIdx + 1600);
    expect(block).toContain('STRATEGY_DECISION_CONTINUATION');
    expect(block).toContain('shouldContinue: true');
    expect(block).toContain('if (!continuationDecision.shouldContinue)');
    expect(block).toContain('STRATEGY_OBSERVE_CONTINUATION_ROUND');
    expect(block).toContain('reasons: [\'budget\']');
    expect(block).toContain('round: continuationCount + 1');
  });
});

describe('T8 A4 错误分类决策钩子', () => {
  it('恢复分支全部不适用后派发（默认 abort），动作执行前落位', () => {
    // info 以派发默认决策字面量为锚（import 行不含）
    const dispatchIdx = indexOfOrThrow(
      "{ action: 'abort', retryable: evt.retryable === true, truncated: false },",
    );
    const before = chatServiceSource.slice(Math.max(0, dispatchIdx - 900), dispatchIdx);
    // info 派发位于断流续写分支之后、终态收口动作之前
    expect(before).toContain('pendingStreamDropContinueReason = evt.message || evt.code');
    const after = chatServiceSource.slice(dispatchIdx, dispatchIdx + 2000);
    expect(after).toContain('const streamErrMessage = formatIdeStreamErrorMessage(evt);');
    expect(after).toContain('STRATEGY_OBSERVE_ERROR_CLASSIFIED');
  });

  it('灰度覆盖：强制 continue 走断流恢复路径、drop-tool 走纠正续跑路径；控制器已死时回退 abort', () => {
    const dispatchIdx = indexOfOrThrow(
      "{ action: 'abort', retryable: evt.retryable === true, truncated: false },",
    );
    const after = chatServiceSource.slice(dispatchIdx, dispatchIdx + 2400);
    expect(after).toContain("(timedOut || controller.signal.aborted)");
    expect(after).toContain("errorAction === 'continue'");
    expect(after).toContain('pendingSalvageReason = evt.message || evt.code');
    expect(after).toContain("errorAction === 'drop-tool'");
    expect(after).toContain('pendingMalformedContinueReason =');
  });
});

describe('T9 A5 压缩触发决策钩子', () => {
  it('阈值判定产出后接线 evaluateCompactionTrigger，裁剪判定消费覆盖后结论', () => {
    const triggerIdx = indexOfOrThrow('const stepTrigger = resolveCompactTrigger({');
    const block = chatServiceSource.slice(triggerIdx, triggerIdx + 1200);
    expect(block).toContain('evaluateCompactionTrigger({');
    expect(block).toContain('trigger: stepTrigger');
    expect(block).toContain("compactEvaluated.trigger === 'mid-turn' || compactEvaluated.trigger === 'idle'");
  });
});
