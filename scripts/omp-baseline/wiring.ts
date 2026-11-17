/** 基线接线：指标快照读取与场景依赖装配。 */
import {
  readLatencyTurns,
  readThreadCacheMetrics,
  readUsageFacts,
  type BaselineSnapshot,
} from './metrics';
import type { AppClient } from './client';
import type { ScenarioDeps } from './scenarios';
import { isRecord, settingsSetPath } from './setup';
import type { AuxProbeContext } from './auxProbe';

/** 指标调用器签名。 */
export type MetricsInvoker = (channel: string, ...args: unknown[]) => Promise<unknown>;

/** 创建指标快照读取器。 */
export function createCapture(input: {
  metricsInvoke: MetricsInvoker;
  threadId: string;
  runStartedAt: number;
  debug: boolean;
}): () => Promise<BaselineSnapshot> {
  return async () => {
    const usage = await input.metricsInvoke('usageStats:range', {
      fromMs: input.runStartedAt,
      toMs: Date.now() + 60_000,
    });
    if (isRecord(usage) && usage.ok === false) {
      throw new Error(`usageStats:range 不可用: ${JSON.stringify(usage).slice(0, 300)}`);
    }
    const threadRaw = await input.metricsInvoke('usageStats:threadMetrics', input.threadId);
    const latencyRaw = await input.metricsInvoke('chat:latencyMetrics', {
      threadId: input.threadId,
      limit: 20,
    });
    if (input.debug) {
      console.error('[baseline] threadMetrics', JSON.stringify(threadRaw).slice(0, 800));
      console.error('[baseline] latencyMetrics', JSON.stringify(latencyRaw).slice(0, 800));
    }
    return {
      usage: readUsageFacts(usage),
      thread: readThreadCacheMetrics(threadRaw),
      turns: readLatencyTurns(latencyRaw),
    };
  };
}

/** 装配场景依赖（主线程 + 设置写入 + 辅助探针）。 */
export function createScenarioDeps(input: {
  app: AppClient;
  capture: () => Promise<BaselineSnapshot>;
  threadId: string;
  fixtureDir: string;
  workspaceRoot: string;
  auxProbe?: AuxProbeContext;
}): ScenarioDeps {
  return {
    invoke: input.app.invoke,
    sendAndWait: (prompt, mode, timeoutMs) =>
      input.app.sendAndWait({ threadId: input.threadId, prompt, mode, timeoutMs }),
    readMessages: () => input.app.readMessages(input.threadId),
    capture: input.capture,
    fixtureDir: input.fixtureDir,
    workspaceRoot: input.workspaceRoot,
    threadId: input.threadId,
    setSettings: (dotPath, value) => settingsSetPath(input.app.invoke, dotPath, value),
    ...(input.auxProbe
      ? {
          auxProbe: {
            setMode: input.auxProbe.setMode,
            hits: input.auxProbe.hits,
            resetHits: input.auxProbe.resetHits,
            entryId: input.auxProbe.entryId,
          },
        }
      : {}),
  };
}
