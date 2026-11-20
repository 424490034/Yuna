/**
 * C8 缓存/压缩端到端指标采集（真实长会话）
 *
 * 真实链路：启动 IDE → 新建会话 → 预热 → 多轮长上下文填充 → `/compact` → 压缩后复跑一轮。
 * - 缓存命中与上下文 token：取自真实 wire 用量（chat:latencyMetrics / usageStats:range）；
 * - 压缩前后 token：取自真实压缩分隔线账目（tokensBefore / tokensAfter / freedTokens）；
 * - 事件循环 p95：在主进程内注入采样器，压缩期间真实采样，不使用短切片微基准。
 *
 * 用法：pnpm run omp:c8 -- [--model <id>] [--turns 5] [--fill-repeat 2000] [--out <file>]
 */

import fs from 'node:fs';
import path from 'node:path';
import { createAppClient, createNodeServerInvoker } from '../omp-baseline/client';
import {
  aggregateLatencyTurns,
  readLatencyTurns,
  readUsageFacts,
  type LatencyTurn,
  type UsageFacts,
} from '../omp-baseline/metrics';
import {
  CACHE_DIR,
  connectCdp,
  killTree,
  launchIde,
  poll,
  sleep,
  waitReady,
} from '../omp-baseline/runtime';
import {
  assertIdeToolPrerequisites,
  createFixtures,
  isRecord,
  pickDefaultModel,
  readGitInfo,
  settingsSetPath,
  waitForApp,
} from '../omp-baseline/setup';
import {
  connectInspector,
  installLoopSampler,
  readLoopLag,
  resetLoopSampler,
  type LoopLagSummary,
} from './inspector';
import {
  applyAnthropicCacheBreakpoints,
  type CacheBreakpointMessage,
} from '../../src/main/utils/aiRuntime/ide/chat/anthropicCacheCore';
import {
  StablePrefixCache,
  computeStablePrefix,
  isSameStablePrefix,
} from '../../src/main/utils/aiRuntime/ide/chat/contextEntries/stablePrefix';
import { resolveModelCompactionThreshold } from '../../src/main/utils/aiRuntime/ide/chat/modelCompactionThresholdCore';
import { preflightSnapcompactReaderView } from '../../src/main/utils/aiRuntime/ide/chat/snapcompactReaderViewCore';

/** 默认输出路径。 */
const OUTPUT_RELATIVE = path.join('docs', 'omp1期', 'evidence', 'omp-c8-cache-compaction.json');

/** 压缩分隔线账目。 */
interface DividerFacts {
  level: string;
  trigger: string;
  method: string;
  tokensBefore: number;
  tokensAfter: number;
  freedTokens: number;
  compressedCount: number;
  keptCount: number;
}

/** 单轮真实样本。 */
interface TurnSample {
  index: number;
  kind: 'warmup' | 'fill' | 'post-compact';
  durationMs: number;
  ttftMs: number | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  hitRate: number | null;
  loop: LoopLagSummary;
}

/** 采集参数。 */
export interface CollectArgs {
  modelId: string;
  turns: number;
  fillRepeat: number;
  outFile: string;
}

/** 解析命令行参数。 */
export function parseCollectArgs(argv: string[]): CollectArgs {
  const options: CollectArgs = {
    modelId: '',
    turns: 5,
    fillRepeat: 2000,
    outFile: path.resolve(OUTPUT_RELATIVE),
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--model') {
      options.modelId = argv[index + 1] ?? '';
      index += 1;
    } else if (arg === '--turns') {
      const parsed = Number(argv[index + 1]);
      options.turns = Number.isInteger(parsed) && parsed > 0 ? parsed : options.turns;
      index += 1;
    } else if (arg === '--fill-repeat') {
      const parsed = Number(argv[index + 1]);
      options.fillRepeat = Number.isInteger(parsed) && parsed > 0 ? parsed : options.fillRepeat;
      index += 1;
    } else if (arg === '--out') {
      options.outFile = path.resolve(argv[index + 1] ?? options.outFile);
      index += 1;
    }
  }
  return options;
}

/** 从消息列表里读取最后一条压缩分隔线账目。 */
function readDivider(messages: unknown[]): DividerFacts | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!isRecord(message) || !isRecord(message.meta)) {
      continue;
    }
    const divider = message.meta.compactionDivider;
    if (!isRecord(divider) || divider.kind !== 'compaction_divider') {
      continue;
    }
    return {
      level: typeof divider.level === 'string' ? divider.level : '',
      trigger: typeof divider.trigger === 'string' ? divider.trigger : '',
      method: typeof divider.method === 'string' ? divider.method : '',
      tokensBefore: typeof divider.tokensBefore === 'number' ? divider.tokensBefore : 0,
      tokensAfter: typeof divider.tokensAfter === 'number' ? divider.tokensAfter : 0,
      freedTokens: typeof divider.freedTokens === 'number' ? divider.freedTokens : 0,
      compressedCount: typeof divider.compressedCount === 'number' ? divider.compressedCount : 0,
      keptCount: typeof divider.keptCount === 'number' ? divider.keptCount : 0,
    };
  }
  return null;
}

/** 从消息列表里读取最后一条 /compact 反馈文案。 */
function readCompactNotice(messages: unknown[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!isRecord(message) || message.role !== 'user') {
      continue;
    }
    if (isRecord(message.meta) && message.meta.compactCommand === true) {
      return typeof message.content === 'string' ? message.content.slice(0, 300) : '';
    }
  }
  return '';
}

/** 计算单轮命中率（两位小数）。 */
function hitRateOf(inputTokens: number, cacheReadTokens: number): number | null {
  if (inputTokens <= 0) {
    return null;
  }
  return Math.round((cacheReadTokens / inputTokens) * 10000) / 100;
}

/** 统计消息中的缓存断点下标。 */
function breakpointIndexes(messages: readonly CacheBreakpointMessage[]): number[] {
  const indexes: number[] = [];
  messages.forEach((message, index) => {
    const anthropic = message.providerOptions?.anthropic as { cacheControl?: unknown } | undefined;
    if (anthropic?.cacheControl) {
      indexes.push(index);
    }
  });
  return indexes;
}

/** 采集生产核心静态断言（稳定前缀、断点锚位、阈值、归档视图）。 */
function collectStaticChecks(): Record<string, unknown> {
  const system = '系统提示：C8 长会话';
  const tools = [{ name: 'read_file', description: '读取', inputSchema: { type: 'object' } }];
  const cache = new StablePrefixCache();
  cache.build({ system, tools });
  const baselineMessages: CacheBreakpointMessage[] = [];
  for (let turn = 1; turn <= 6; turn += 1) {
    baselineMessages.push({ role: 'user', content: `第 ${turn} 轮任务` });
    baselineMessages.push({ role: 'assistant', content: `第 ${turn} 轮完成` });
  }
  const lastRealUserIndex = baselineMessages.length - 2;
  const anchorStableAcrossInjections = [1, 2, 3].every((injected) => {
    const injectedMessages = [
      ...baselineMessages,
      ...Array.from({ length: injected }, (_, index) => ({
        role: 'user',
        content: `<task-step-report kind="progress" step-id="c8-${index}">步骤完成</task-step-report>`,
      })),
    ];
    return breakpointIndexes(applyAnthropicCacheBreakpoints(injectedMessages)).includes(
      lastRealUserIndex,
    );
  });
  const threshold = resolveModelCompactionThreshold(200_000);
  const smallWindow = resolveModelCompactionThreshold(100_000);
  const preflight = preflightSnapcompactReaderView({
    supportsVision: false,
    blocks: [{ type: 'image', data: 'png', mimeType: 'image/png' }],
    textBlocks: [{ type: 'text', text: '归档文本' }],
    textSummary: '归档摘要',
    estimatedImageTokens: 5024,
  });
  return {
    stablePrefix: {
      fingerprint: cache.fingerprint,
      bytesUnchanged: isSameStablePrefix(
        computeStablePrefix({ system, tools }),
        computeStablePrefix({ system, tools }),
      ),
      breakpoints: breakpointIndexes(applyAnthropicCacheBreakpoints(baselineMessages)),
      lastRealUserIndex,
      anchorStableAcrossInjections,
    },
    threshold: {
      source: threshold.source,
      tierKey: threshold.tierKey,
      thresholdTokens: threshold.thresholdTokens,
      smallWindowThresholdTokens: smallWindow.thresholdTokens,
    },
    snapcompact: {
      viewKind: preflight.viewKind,
      injectedTokens: preflight.injectedTokens,
      imageFrameCount: preflight.imageFrameCount,
      textBlockCount: preflight.textBlockCount,
      readable: preflight.readable,
    },
  };
}

/** 主流程。 */
async function main(): Promise<void> {
  const options = parseCollectArgs(process.argv.slice(2));
  assertIdeToolPrerequisites();
  const launcher = launchIde();
  let app: ReturnType<typeof createAppClient> | undefined;
  let cdp: Awaited<ReturnType<typeof connectCdp>> | undefined;
  let threadId = '';
  let fixtureDir = '';
  try {
    const ready = await waitReady(launcher);
    cdp = await connectCdp(ready.cdpPort);
    const settings = await waitForApp(cdp);
    const modelId = options.modelId || pickDefaultModel(settings);
    if (!modelId) {
      throw new Error('未找到可用模型，请通过 --model 指定');
    }
    app = createAppClient({ cdp, modelId });
    const metricsInvoke =
      ready.nodeServerPort && ready.nodeServerPort > 0
        ? createNodeServerInvoker(ready.nodeServerPort)
        : app.invoke;
    const usageDir = path.join(CACHE_DIR, 'usage', String(Date.now()));
    fs.mkdirSync(usageDir, { recursive: true });
    await settingsSetPath(app.invoke, 'models.defaultModel', modelId);
    await settingsSetPath(app.invoke, 'models.thinkingByModelId', { [modelId]: 'low' });
    await settingsSetPath(app.invoke, 'usageStats.enabled', true);
    await settingsSetPath(app.invoke, 'usageStats.dataDir', usageDir);
    const workspaceRoot = process.cwd();
    fixtureDir = createFixtures(workspaceRoot);
    await app.invoke('workspace:openPath', workspaceRoot);
    await sleep(1500);
    cdp.ws.close();
    cdp = await connectCdp(ready.cdpPort);
    await waitForApp(cdp);
    app = createAppClient({ cdp, modelId });
    const created = await app.invoke('threads:create', workspaceRoot);
    threadId = isRecord(created) && typeof created.id === 'string' ? created.id : '';
    if (!threadId) {
      throw new Error('threads:create 未返回 id');
    }
    await app.invoke('threads:rename', threadId, `OMP-C8-${Date.now()}`);
    const inspectPort = ready.inspectPort ?? Number(process.env.YUNA_DEBUG_INSPECT_PORT ?? 9232);
    const inspector = await connectInspector(inspectPort);
    const runStartedAt = Date.now();
    const turns: TurnSample[] = [];
    const readTurns = async (): Promise<LatencyTurn[]> => {
      const raw = await metricsInvoke('chat:latencyMetrics', { threadId, limit: 20 });
      return readLatencyTurns(raw);
    };
    const sendTurn = async (
      kind: TurnSample['kind'],
      text: string,
      timeoutMs: number,
    ): Promise<TurnSample> => {
      const before = await readTurns();
      const known = new Set(before.map((turn) => turn.turnId));
      await resetLoopSampler(inspector);
      const startedAt = Date.now();
      await app!.sendAndWait({ threadId, prompt: text, mode: 'agent', timeoutMs });
      const durationMs = Date.now() - startedAt;
      const loop = await readLoopLag(inspector);
      const fresh = (await readTurns()).filter((turn) => !known.has(turn.turnId));
      const turn = fresh.at(-1);
      return {
        index: turns.length + 1,
        kind,
        durationMs,
        ttftMs: turn?.ttftMs ?? null,
        inputTokens: turn?.inputTokens ?? 0,
        outputTokens: turn?.outputTokens ?? 0,
        cacheReadTokens: turn?.cacheReadTokens ?? 0,
        cacheWriteTokens: turn?.cacheWriteTokens ?? 0,
        hitRate: hitRateOf(turn?.inputTokens ?? 0, turn?.cacheReadTokens ?? 0),
        loop,
      };
    };
    await installLoopSampler(inspector);
    turns.push(await sendTurn('warmup', '请记住标记 OMP-C8-WARM，不要调用任何工具，只回复 OK。', 120_000));
    for (let index = 1; index <= options.turns; index += 1) {
      const fill = `C8 上下文填充第 ${index} 段。`.repeat(options.fillRepeat);
      turns.push(await sendTurn('fill', `${fill}\n\n只回复 OK。`, 300_000));
    }
    const preCompactTurn = turns.at(-1);
    // info 手动压缩：本地命令立即返回，真实压缩在后台执行，必须等分隔线出现
    await resetLoopSampler(inspector);
    const compactStartedAt = Date.now();
    const compactSend = await app.invoke('chat:send', {
      threadId,
      text: '/compact',
      mode: 'agent',
      modelId,
      streamNonce: `omp-c8-compact-${Date.now()}`,
    });
    if (!isRecord(compactSend) || compactSend.ok !== true) {
      throw new Error(`/compact 发送失败: ${JSON.stringify(compactSend).slice(0, 300)}`);
    }
    let divider: DividerFacts | null = null;
    let compactMessages: unknown[] = [];
    try {
      const state = await poll(
        async () => {
          compactMessages = await app!.readMessages(threadId);
          divider = readDivider(compactMessages);
          return { divider, notice: divider ? '' : readCompactNotice(compactMessages) };
        },
        (value) => value.divider !== null || /compact.*(失败|已压缩|无需)/.test(value.notice),
        300_000,
        1500,
      );
      divider = state.divider;
    } finally {
      // info 失败也要保留真实耗时与采样窗口
    }
    const compactDurationMs = Date.now() - compactStartedAt;
    const compactLoop = await readLoopLag(inspector);
    const compactNotice = divider ? '' : readCompactNotice(compactMessages);
    turns.push(await sendTurn('post-compact', '只回复 OK。', 120_000));
    const postTurn = turns.at(-1);
    const threadRaw = await metricsInvoke('usageStats:threadMetrics', threadId);
    const facts = readUsageFacts(
      await metricsInvoke('usageStats:range', { fromMs: runStartedAt, toMs: Date.now() + 60_000 }),
    ) as UsageFacts;
    const latency = aggregateLatencyTurns(await readTurns());
    const payload = {
      schemaVersion: 2,
      generatedAt: new Date().toISOString(),
      git: readGitInfo(),
      runtime: {
        node: process.version,
        platform: process.platform,
        modelId,
        threadId,
        workspaceRoot,
        inspectPort,
        loopSampler: { process: 'main', intervalMs: 10 },
      },
      s1: {
        source: '真实长会话逐轮 wire 用量',
        turns,
        totals: {
          turns: turns.length,
          inputTokens: turns.reduce((sum, turn) => sum + turn.inputTokens, 0),
          cacheReadTokens: turns.reduce((sum, turn) => sum + turn.cacheReadTokens, 0),
          cacheWriteTokens: turns.reduce((sum, turn) => sum + turn.cacheWriteTokens, 0),
          hitRate: hitRateOf(
            turns.reduce((sum, turn) => sum + turn.inputTokens, 0),
            turns.reduce((sum, turn) => sum + turn.cacheReadTokens, 0),
          ),
        },
      },
      s4: {
        source: '真实 /compact 压缩',
        preCompact: {
          inputTokens: preCompactTurn?.inputTokens ?? 0,
          cacheReadTokens: preCompactTurn?.cacheReadTokens ?? 0,
          hitRate: preCompactTurn?.hitRate ?? null,
        },
        postCompact: {
          inputTokens: postTurn?.inputTokens ?? 0,
          cacheReadTokens: postTurn?.cacheReadTokens ?? 0,
          hitRate: postTurn?.hitRate ?? null,
        },
        divider,
        notice: compactNotice,
        compactDurationMs,
        compactSuccess: divider !== null,
      },
      eventLoop: {
        compact: compactLoop,
        fill: turns.filter((turn) => turn.kind === 'fill').map((turn) => turn.loop),
      },
      usage: facts,
      latency: {
        turns: latency.turns,
        ttftP50Ms: latency.ttftP50Ms,
        ttftP95Ms: latency.ttftP95Ms,
        durationP95Ms: latency.durationP95Ms,
        hitRate: latency.hitRate,
      },
      thread: threadRaw,
      staticChecks: collectStaticChecks(),
      commands: ['pnpm run omp:c8 -- --model <id>'],
      notes: [
        '所有数值来自本次真实会话；未使用归档 wire 重建。',
        '事件循环在主进程内按 10ms 间隔采样，lag 为扣除采样间隔后的阻塞时长。',
        '压缩分隔线账目由真实 /compact 产生；压缩失败时 divider 为 null 并保留回显文案。',
      ],
    };
    fs.mkdirSync(path.dirname(options.outFile), { recursive: true });
    fs.writeFileSync(options.outFile, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    console.log(`[omp-c8] 证据已写入 ${path.relative(process.cwd(), options.outFile)}`);
    console.log(
      `[omp-c8] 轮次=${turns.length} 命中率=${String(payload.s1.totals.hitRate)}% ` +
        `压缩前=${String(payload.s4.preCompact.inputTokens)} 压缩后=${String(payload.s4.postCompact.inputTokens)} ` +
        `divider=${divider ? 'yes' : 'no'} 压缩事件循环p95=${compactLoop.lagP95Ms}ms ` +
        `最大=${compactLoop.lagMaxMs}ms`,
    );
  } finally {
    if (fixtureDir) {
      fs.rmSync(fixtureDir, { recursive: true, force: true });
    }
    if (app && threadId) {
      app.invoke('threads:delete', threadId).catch(() => undefined);
    }
    try {
      cdp?.ws.close();
    } catch {
      // CDP 已关闭时忽略。
    }
    killTree(launcher.pid);
  }
}

void main().catch((error: unknown) => {
  console.error(`[omp-c8] 采集失败: ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  process.exitCode = 1;
});
