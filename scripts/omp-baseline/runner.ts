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
  ScenarioOutcome,
  ScenarioResult,
} from './scenarioTypes';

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
