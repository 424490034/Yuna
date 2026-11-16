/** 六期 Wave 0 基线场景：长任务、工具、子代理、等待、浏览器、压缩。 */
import {
  aggregateLatencyTurns,
  countToolCalls,
  diffLatencyTurns,
  diffUsageFacts,
  readThreadCacheMetrics,
  type BaselineSnapshot,
  type LatencyAggregate,
  type ThreadCacheMetrics,
  type ToolCallCounts,
  type UsageDelta,
} from './metrics';

/** 场景执行状态。 */
export type ScenarioStatus = 'pass' | 'warn' | 'fail';

/** 基线依赖的应用调用面。 */
export interface ScenarioDeps {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  sendAndWait: (prompt: string, mode?: string, timeoutMs?: number) => Promise<string>;
  readMessages: () => Promise<unknown[]>;
  capture: () => Promise<BaselineSnapshot>;
  fixtureDir: string;
}

/** 场景执行结果。 */
export interface ScenarioOutcome {
  status: ScenarioStatus;
  reply: string;
  note?: string;
}

/** 场景定义。 */
export interface ScenarioDefinition {
  id: string;
  title: string;
  run: (deps: ScenarioDeps) => Promise<ScenarioOutcome>;
}

/** 场景落盘结果。 */
export interface ScenarioResult {
  id: string;
  title: string;
  status: ScenarioStatus;
  durationMs: number;
  replyPreview: string;
  note?: string;
  usage: UsageDelta;
  latency: LatencyAggregate;
  toolCalls: ToolCallCounts;
  thread: ThreadCacheMetrics;
}

/** 默认基线场景顺序。 */
export const DEFAULT_SCENARIO_IDS = [
  'longtask',
  'tools',
  'subagent',
  'wait',
  'browser',
  'compaction',
] as const;

/** 统计文本中命中的标记数。 */
function countMarkers(text: string, markers: string[]): number {
  return markers.filter((marker) => text.includes(marker)).length;
}

/** 生成 6 轮长任务场景。 */
function createLongTaskScenario(): ScenarioDefinition {
  return {
    id: 'longtask',
    title: '6 轮长任务与缓存前缀',
    run: async (deps) => {
      const replies: string[] = [];
      for (let index = 1; index <= 6; index += 1) {
        const prompt =
          index === 1
            ? `第 1 轮：记住标记 OMP-LONG-${index}，只回复 OK-1。`
            : `第 ${index} 轮：继续保留之前的标记，并记住新标记 OMP-LONG-${index}，只回复 OK-${index}。`;
        const reply = await deps.sendAndWait(prompt, 'agent', 240_000);
        if (!reply.trim()) {
          throw new Error(`第 ${index} 轮没有返回文本`);
        }
        replies.push(reply);
      }
      return { status: 'pass', reply: replies.join(' | ') };
    },
  };
}

/** 生成 10 个工具结果场景。 */
function createToolsScenario(): ScenarioDefinition {
  return {
    id: 'tools',
    title: '10 个工具结果',
    run: async (deps) => {
      const markers = Array.from({ length: 10 }, (_, index) => `OMP-FIXTURE-${index + 1}`);
      const reply = await deps.sendAndWait(
        `请使用 read 逐个读取 ${deps.fixtureDir} 下的 10 个 fixture 文件，最后只回复每个文件的 OMP-FIXTURE 标记，用逗号分隔。`,
        'agent',
        300_000,
      );
      const hits = countMarkers(reply, markers);
      return {
        status: hits === 10 ? 'pass' : hits > 0 ? 'warn' : 'fail',
        reply,
        note: `命中 ${hits}/10 个 fixture 标记`,
      };
    },
  };
}

/** 生成子代理并行场景。 */
function createSubagentScenario(): ScenarioDefinition {
  return {
    id: 'subagent',
    title: '子代理并行与结果归集',
    run: async (deps) => {
      const reply = await deps.sendAndWait(
        `请使用 TaskCreate 并行派发 2 个 explore 子代理，分别读取 ${deps.fixtureDir}/fixture-01.txt 和 ${deps.fixtureDir}/fixture-02.txt，然后汇总两个 OMP-FIXTURE 标记。不要自己读取文件。`,
        'agent',
        300_000,
      );
      const hits = countMarkers(reply, ['OMP-FIXTURE-1', 'OMP-FIXTURE-2']);
      return {
        status: hits === 2 ? 'pass' : 'warn',
        reply,
        note: `命中 ${hits}/2 个子代理结果标记`,
      };
    },
  };
}

/** 生成后台命令等待场景。 */
function createWaitScenario(): ScenarioDefinition {
  return {
    id: 'wait',
    title: '后台命令与等待唤醒',
    run: async (deps) => {
      const reply = await deps.sendAndWait(
        '请使用 bash 的 async:true 启动命令 node -e "setTimeout(()=>console.log(\'OMP_WAIT_OK\'),2000)"，然后调用 wait 工具等待该后台任务完成，最后回复 OMP_WAIT_OK。',
        'agent',
        300_000,
      );
      return {
        status: reply.includes('OMP_WAIT_OK') ? 'pass' : 'warn',
        reply,
      };
    },
  };
}

/** 生成内置浏览器场景。 */
function createBrowserScenario(): ScenarioDefinition {
  return {
    id: 'browser',
    title: '浏览器打开与读取',
    run: async (deps) => {
      const reply = await deps.sendAndWait(
        '请使用浏览器工具打开 https://httpbin.org/uuid，读取返回 JSON 中的 uuid 字段，只回复该 uuid。禁止使用 bash、curl 或其他命令行工具。',
        'agent',
        300_000,
      );
      const matched = reply.match(
        /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i,
      );
      return {
        status: matched ? 'pass' : 'warn',
        reply,
        note: matched ? `读取到 uuid ${matched[0]}` : '未读取到浏览器返回的 uuid',
      };
    },
  };
}

/** 生成长上下文压缩场景。 */
function createCompactionScenario(): ScenarioDefinition {
  return {
    id: 'compaction',
    title: '长上下文压缩',
    run: async (deps) => {
      const fill = '基线上下文填充。'.repeat(3000);
      await deps.sendAndWait(`${fill}\n\n只回复 OK。`, 'agent', 300_000);
      const reply = await deps.sendAndWait('/compact', 'agent', 240_000);
      return {
        status: reply.trim() ? 'pass' : 'warn',
        reply,
      };
    },
  };
}

/** 返回全部基线场景定义。 */
export function createScenarioDefinitions(): ScenarioDefinition[] {
  return [
    createLongTaskScenario(),
    createToolsScenario(),
    createSubagentScenario(),
    createWaitScenario(),
    createBrowserScenario(),
    createCompactionScenario(),
  ];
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
  };
}

/** 顺序执行选中的基线场景。 */
export async function runScenarios(args: {
  deps: ScenarioDeps;
  selectedIds: string[];
}): Promise<ScenarioResult[]> {
  const results: ScenarioResult[] = [];
  for (const definition of createScenarioDefinitions()) {
    if (!args.selectedIds.includes(definition.id)) {
      continue;
    }
    results.push(await runOne(definition, args.deps));
  }
  return results;
}
