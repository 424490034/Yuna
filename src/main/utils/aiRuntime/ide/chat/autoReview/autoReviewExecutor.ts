/**
 * 自动审批审查执行器：门决策管线依赖的完整审查实现。
 * 组装链：事实状态（线程日志折迭）→ 压缩链补齐 → 请求渲染 → 判定规则选择
 * → 模型交换（交换循环）→ 裁决解析。审查模型跟随 IDE 线程当前对话模型，
 * DeepSeek 系模型自动启用严格判定规则。
 * 本文件是挂接层：持有官方包服务依赖（经注入的最小面），决策逻辑无 IO。
 */
import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Session } from '@deepseek-ai/dsh-session';
import { SessionId } from '@deepseek-ai/dsh-session';
import { MessageId } from '@deepseek-ai/dsh-llm';
import type { ToolCallBlock } from '@deepseek-ai/dsh-llm';
import type { AuxiliarySelection } from '@deepseek-ai/dsh-auxiliary-model';
import { review } from './reviewCore';
import { judgingRulesFor, type JudgingRules } from './policyCore';
import { buildReviewRequest } from './requestCore';
import { neededSeqsOf, resolveTranscriptNodes, SessionEventCache } from './contextCore';
import { compactionChainOf, type AutoReviewFacts } from './factsCore';
import { allCallsSafe } from './safeCallsCore';
import type { AutoReviewCallVerdict, AutoReviewFailure } from './types';
import type { GateResponse, GateReviewResult } from './autoReviewGateCore';

/** 审查模型选路依赖：跟随对话模型解析审查 route（含推理强度） */
export type ReviewRouteResolver = (threadId: string, signal: AbortSignal) => Promise<AuxiliarySelection>;

/** 审查执行器构造依赖（宿主注入的最小服务面） */
export interface AutoReviewExecutorDeps {
  /** cordis 根上下文（fs/sandboxPolicy/workingDirectory 服务读取面） */
  readonly ctx: Context;
  /** 在审代理（官方门面代理，session 提供日志读取与工具历史） */
  readonly agent: Agent;
  /** 线程 id */
  readonly threadId: string;
  /** 审查模型选路器（跟随对话模型） */
  readonly resolveSelection: ReviewRouteResolver;
  /** safeCalls 开关（设置实时读取） */
  readonly safeCallsEnabled: () => boolean;
  /** 当前线程事实状态提供器（threadFactsBridge 折迭产物） */
  readonly factsOf: () => AutoReviewFacts;
  /** 审查模型交换的会话 id（隔离按会话划分的路由缓存） */
  readonly sessionId: () => string;
}

/** 线程事件缓存（跨审查共享；线程销毁时逐出） */
const eventCaches = new Map<string, SessionEventCache>();

/** 取线程事件缓存（缺失即建） */
function eventCacheOf(threadId: string): SessionEventCache {
  let cache = eventCaches.get(threadId);
  if (cache === undefined) {
    cache = new SessionEventCache();
    eventCaches.set(threadId, cache);
  }
  return cache;
}

/** 逐出线程事件缓存 */
export function evictExecutorCache(threadId: string): void {
  eventCaches.delete(threadId);
}

/**
 * 组装门决策管线可用的审查执行器。
 * @param deps 宿主注入依赖
 * @returns 审查执行器（review + 安全捷径）
 */
export function createAutoReviewExecutor(deps: AutoReviewExecutorDeps): {
  review(response: GateResponse, signal: AbortSignal): Promise<GateReviewResult>;
  allCallsSafe(calls: readonly { id: string; name: string; arguments: string }[], signal: AbortSignal): Promise<boolean>;
  safeCallsEnabled: boolean;
} {
  const { ctx, agent } = deps;
  return {
    safeCallsEnabled: deps.safeCallsEnabled(),
    async allCallsSafe(calls, signal) {
      // info 官方安全捷径：门侧调用块与 safeCallsCore 输入形状一致（id/name/arguments）
      const blocks = calls.map(
        (call) => ({ type: 'tool-call' as const, id: call.id, name: call.name, arguments: call.arguments }),
      ) as unknown as ToolCallBlock[];
      return allCallsSafe(ctx, agent, blocks, signal);
    },
    async review(response: GateResponse, signal): Promise<GateReviewResult> {
      try {
        const selection = await deps.resolveSelection(deps.threadId, signal);
        const judgingRules: JudgingRules = judgingRulesFor(selection.route.model);
        const session: Session = agent.session;
        // info 压缩链补齐：主压缩未覆盖的区间按序摘要（无受信任内容沿承上一份）
        const caughtUp = await catchUpCompactions(session, deps, selection, judgingRules, signal);
        if (caughtUp.kind === 'failed') {
          return { kind: 'failed', failure: caughtUp.failure };
        }
        const facts = caughtUp.facts;
        const cache = eventCacheOf(deps.threadId);
        const events = await cache.resolve(session, neededSeqsOf(facts.activeNodes, []));
        signal.throwIfAborted();
        const nodes = resolveTranscriptNodes(facts.activeNodes, events, facts.imageOffloads);
        // info 在审消息按事实状态内的助手节点定位；渲染失败（无调用/不在历史）按技术失败收口
        const request = buildReviewRequest({
          nodes,
          tools: session.toolHistory(),
          facts,
          compactionSummary: caughtUp.summary,
          reviewed: MessageId(response.messageId),
        });
        const result = await review(
          { ctx, agent, selection, judgingRules, signal },
          { ...request, calls: request.calls },
        );
        if (result.kind !== 'verdict') {
          return result;
        }
        // info 裁决按 callId 映射回门侧响应顺序；缺失裁决按位补高风险拒绝占位（保位防编号错位）
        const byId = new Map(result.calls.map((verdict) => [verdict.callId, verdict]));
        const aligned: AutoReviewCallVerdict[] = response.calls.map((call) => {
          const verdict = byId.get(call.id);
          if (verdict !== undefined) {
            return verdict;
          }
          return {
            callId: call.id,
            name: call.name,
            risk: 'high' as const,
            userApproval: null,
            rationale: 'the verdict for this call is missing',
            outcome: 'deny' as const,
          };
        });
        return { kind: 'verdict', calls: aligned, route: result.route, attempts: result.attempts };
      } catch (error) {
        if (signal.aborted) throw error;
        const message = error instanceof Error ? error.message : String(error);
        return {
          kind: 'failed',
          failure: { code: 'UNKNOWN', message: `the review failed unexpectedly (${message})` },
        };
      }
    },
  };
}

/**
 * 压缩链补齐：主压缩未覆盖的区间按序摘要为受信任用户指令摘要；
 * 无受信任内容的区间直接沿承上一份摘要（零模型调用）。
 * @param session 官方会话（日志读取）
 * @param deps 执行器依赖（事实状态提供）
 * @param selection 审查模型选路
 * @param judgingRules 判定规则
 * @param signal 取消信号
 * @returns 补齐后的最新摘要与最新事实状态；失败时返回结构化失败
 */
async function catchUpCompactions(
  session: Session,
  deps: AutoReviewExecutorDeps,
  selection: AuxiliarySelection,
  judgingRules: JudgingRules,
  signal: AbortSignal,
): Promise<{ kind: 'ok'; summary: string | null; facts: AutoReviewFacts } | { kind: 'failed'; failure: AutoReviewFailure }> {
  const facts = deps.factsOf();
  const chain = compactionChainOf(facts);
  if (chain.pending.length === 0) {
    return { kind: 'ok', summary: chain.summary, facts };
  }
  // info 动态导入避免同步加载压缩模块的循环依赖（compactCore 仅压缩时使用）
  const { compactContext } = await import('./compactCore');
  const { buildCompactionRequest } = await import('./requestCore');
  const { appendPluginRecord } = await import('@deepseek-ai/dsh-session-store');
  const cache = eventCacheOf(deps.threadId);
  let prevSummary = chain.summary ?? '';
  let prevCompactionId = chain.lastCoveredId;
  try {
    for (const block of chain.pending) {
      signal.throwIfAborted();
      const currentFacts = deps.factsOf();
      if (!block.hasTrusted) {
        appendPluginRecord(session, 'plugin:auto-review/compaction', {
          compactionId: block.compactionId,
          prevCompactionId,
          summary: prevSummary,
          attempts: 0,
        });
        prevCompactionId = block.compactionId;
        continue;
      }
      const events = await cache.resolve(session, neededSeqsOf(block.nodes, block.headerSeqs, block.systemSeq));
      signal.throwIfAborted();
      const { resolveCompactionSpan } = await import('./contextCore');
      const span = resolveCompactionSpan(block, events, currentFacts.imageOffloads);
      const request = buildCompactionRequest({
        system: span.system,
        tools: span.tools,
        nodes: span.nodes,
        facts: currentFacts,
        priorSummary: prevSummary === '' ? null : prevSummary,
      });
      const compacted = await compactContext(
        { ctx: deps.ctx, sessionId: SessionId(deps.sessionId()), selection, judgingRules, signal },
        request,
      );
      if (compacted.kind === 'failed') {
        return { kind: 'failed', failure: compacted.failure };
      }
      appendPluginRecord(session, 'plugin:auto-review/compaction', {
        compactionId: block.compactionId,
        prevCompactionId,
        summary: compacted.summary,
        route: compacted.route,
        attempts: compacted.attempts,
      });
      prevSummary = compacted.summary;
      prevCompactionId = block.compactionId;
    }
    return { kind: 'ok', summary: prevSummary, facts: deps.factsOf() };
  } finally {
    cache.prune(deps.threadId, deps.factsOf());
  }
}
