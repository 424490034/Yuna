/** 基线场景执行器：前后指标差分与顺序调度。 */
import {
  aggregateLatencyTurns,
  countToolCalls,
  diffLatencyTurns,
  diffUsageFacts,
  readThreadCacheMetrics,
  type ToolCallCounts,
} from './metrics';
import type {
  ScenarioDefinition,
  ScenarioDeps,
  ScenarioMessageShape,
  ScenarioOutcome,
  ScenarioResult,
} from './scenarioTypes';

/** 汇总消息形状，用于判断每轮上下文注入是否增长。 */
export function summarizeMessageShapes(messages: unknown[]): ScenarioMessageShape[] {
  return messages.map((message) => {
    if (typeof message !== 'object' || message === null) {
      return { role: '', chars: 0, metaKeys: [] };
    }
    const record = message as Record<string, unknown>;
    const role = typeof record.role === 'string' ? record.role : '';
    const content = record.content;
    const chars =
      typeof content === 'string'
        ? content.length
        : Array.isArray(content)
          ? JSON.stringify(content).length
          : 0;
    const meta =
      typeof record.meta === 'object' && record.meta !== null && !Array.isArray(record.meta)
        ? Object.keys(record.meta as Record<string, unknown>)
        : [];
    return { role, chars, metaKeys: meta };
  });
}

/** 比较前后工具调用计数，取本次场景新增值。 */
function diffToolCalls(before: ToolCallCounts, after: ToolCallCounts): ToolCallCounts {
  const result: ToolCallCounts = {};
  for (const [name, count] of Object.entries(after)) {
    const delta = count - (before[name] ?? 0);
    if (delta > 0) {
      result[name] = delta;
    }
  }
  return result;
}

/** 执行单个场景并记录前后指标差分。 */
async function runOne(def: ScenarioDefinition, deps: ScenarioDeps): Promise<ScenarioResult> {
  const before = await deps.capture();
  const beforeMessages = await deps.readMessages();
  const beforeTools = countToolCalls(beforeMessages);
  const startedAt = Date.now();
  let outcome: ScenarioOutcome;
  try {
    outcome = await def.run(deps);
  } catch (error) {
    outcome = {
      status: 'fail',
      reply: '',
      note: error instanceof Error ? error.message : String(error),
    };
  }
  const after = await deps.capture();
  const afterMessages = await deps.readMessages();
  const newMessages = afterMessages.slice(beforeMessages.length);
  const latencyTurns = diffLatencyTurns(before.turns, after.turns);
  return {
    id: def.id,
    title: def.title,
    status: outcome.status,
    durationMs: Date.now() - startedAt,
    replyPreview: outcome.reply.replace(/\s+/g, ' ').trim().slice(0, 500),
    ...(outcome.note ? { note: outcome.note } : {}),
    usage: diffUsageFacts(before.usage, after.usage),
    latency: aggregateLatencyTurns(latencyTurns),
    toolCalls: diffToolCalls(beforeTools, countToolCalls(newMessages)),
    thread: readThreadCacheMetrics(after.thread),
    messages: summarizeMessageShapes(newMessages),
  };
}

/** 顺序执行选中的基线场景。 */
export async function runScenarios(args: {
  deps: ScenarioDeps;
  selectedIds: string[];
}): Promise<ScenarioResult[]> {
  const { createScenarioDefinitions } = await import('./scenarios');
  const results: ScenarioResult[] = [];
  for (const definition of createScenarioDefinitions()) {
    if (!args.selectedIds.includes(definition.id)) {
      continue;
    }
    results.push(await runOne(definition, args.deps));
  }
  return results;
}
