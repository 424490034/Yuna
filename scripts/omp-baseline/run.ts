/** 六期 Wave 0 X1 基线采集入口：真实启动 IDE，运行场景并落盘 JSON。 */
import fs from 'node:fs';
import path from 'node:path';
import { createAppClient } from './client';

/** 创建直连 nodeServer 的指标调用器，绕过渲染壳通道缓存。 */
function createNodeServerInvoker(port: number) {
  return async (channel: string, ...args: unknown[]): Promise<unknown> => {
    const response = await fetch(`http://127.0.0.1:${port}/api/ide/chat/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: channel, args }),
    });
    if (!response.ok) {
      throw new Error(`nodeServer ${channel} 失败: ${response.status}`);
    }
    return (await response.json()) as unknown;
  };
}
import {
  aggregateLatencyTurns,
  readLatencyTurns,
  readThreadCacheMetrics,
  readUsageFacts,
  type BaselineSnapshot,
} from './metrics';
import { CACHE_DIR, LAUNCH_LOG, connectCdp, killTree, launchIde, sleep, waitReady } from './runtime';
import {
  DEFAULT_SCENARIO_IDS,
  runScenarios,
  type ScenarioDeps,
} from './scenarios';
import {
  assertIdeToolPrerequisites,
  createFixtures,
  isRecord,
  parseArgs,
  pickDefaultModel,
  printHelp,
  readGitInfo,
  settingsSetPath,
  waitForApp,
} from './setup';

/** 读取核对项名称（缺失时返回占位）。 */
function asAuditName(value: unknown): string {
  return isRecord(value) && typeof value.name === 'string' ? value.name : 'unknown';
}

/** 执行完整基线采集。 */
async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }
  const invalid = options.scenarioIds.filter(
    (id) => !DEFAULT_SCENARIO_IDS.includes(id as (typeof DEFAULT_SCENARIO_IDS)[number]),
  );
  if (invalid.length > 0) {
    throw new Error(`未知场景: ${invalid.join(',')}`);
  }
  let fixtureDir = '';
  let threadId = '';
  let appClient: ReturnType<typeof createAppClient> | undefined;
  let cdp: Awaited<ReturnType<typeof connectCdp>> | undefined;
  let nodeServerPort = 0;
  let modelId = '';
  assertIdeToolPrerequisites();
  const launcher = launchIde();
  try {
    const ready = await waitReady(launcher);
    nodeServerPort = ready.nodeServerPort ?? 0;
    cdp = await connectCdp(ready.cdpPort);
    const settings = await waitForApp(cdp);
    modelId = options.modelId || pickDefaultModel(settings);
    if (!modelId) {
      throw new Error('未找到可用模型，请通过 --model 指定');
    }
    appClient = createAppClient({ cdp, modelId });
    let app = appClient;
    const metricsInvoke =
      nodeServerPort > 0 ? createNodeServerInvoker(nodeServerPort) : app.invoke;
    const usageDir = path.join(CACHE_DIR, 'usage', String(Date.now()));
    fs.mkdirSync(usageDir, { recursive: true });
    await settingsSetPath(app.invoke, 'models.defaultModel', modelId);
    await settingsSetPath(app.invoke, 'models.thinkingByModelId', { [modelId]: 'low' });
    await settingsSetPath(app.invoke, 'usageStats.enabled', true);
    await settingsSetPath(app.invoke, 'usageStats.dataDir', usageDir);
    await sleep(500);
    const runStartedAt = Date.now();
    fixtureDir = createFixtures(process.cwd());
    // info 基线会话固定绑定当前仓库根目录，避免模型写入用户当前打开的外部工作区
    const workspaceRoot = process.cwd();
    await app.invoke('workspace:openPath', workspaceRoot);
    await sleep(1500);
    // info 切换工作区会重建渲染层，重连 CDP 后继续使用新页面上下文
    cdp.ws.close();
    cdp = await connectCdp(ready.cdpPort);
    await waitForApp(cdp);
    appClient = createAppClient({ cdp, modelId });
    app = appClient;
    const created = await app.invoke('threads:create', workspaceRoot);
    threadId = isRecord(created) && typeof created.id === 'string' ? created.id : '';
    if (!threadId) {
      throw new Error('threads:create 未返回 id');
    }
    await app.invoke('threads:rename', threadId, `OMP-BASELINE-${Date.now()}`);
    const capture = async (): Promise<BaselineSnapshot> => {
      const usage = await metricsInvoke('usageStats:range', {
        fromMs: runStartedAt,
        toMs: Date.now() + 60_000,
      });
      if (isRecord(usage) && usage.ok === false) {
        throw new Error(`usageStats:range 不可用: ${JSON.stringify(usage).slice(0, 300)}`);
      }
      const threadRaw = await metricsInvoke('usageStats:threadMetrics', threadId);
      const latencyRaw = await metricsInvoke('chat:latencyMetrics', { threadId, limit: 20 });
      if (options.debug) {
        console.error('[baseline] threadMetrics', JSON.stringify(threadRaw).slice(0, 800));
        console.error('[baseline] latencyMetrics', JSON.stringify(latencyRaw).slice(0, 800));
      }
      return {
        usage: readUsageFacts(usage),
        thread: readThreadCacheMetrics(threadRaw),
        turns: readLatencyTurns(latencyRaw),
      };
    };
    const deps: ScenarioDeps = {
      invoke: app.invoke,
      sendAndWait: (prompt, mode, timeoutMs) =>
        app.sendAndWait({ threadId, prompt, mode, timeoutMs }),
      readMessages: () => app.readMessages(threadId),
      capture,
      fixtureDir,
    };
    const results = await runScenarios({ deps, selectedIds: options.scenarioIds });
    const finalCapture = await capture();
    // info 指标核对：账本/事实/延迟/压缩/等待/浏览器一次回读，失败不掩盖场景结果
    let auditReport: unknown = { ok: false, reason: 'metrics-audit-unavailable' };
    try {
      const auditResponse = await metricsInvoke('metrics:audit', {
        threadId,
        fromMs: runStartedAt,
        toMs: Date.now() + 60_000,
      });
      auditReport =
        isRecord(auditResponse) && isRecord(auditResponse.report)
          ? auditResponse.report
          : { ok: false, reason: 'metrics-audit-empty' };
    } catch (error) {
      auditReport = {
        ok: false,
        reason: error instanceof Error ? error.message : String(error),
      };
    }
    const baseline = {
      schemaVersion: 2,
      generatedAt: new Date().toISOString(),
      git: readGitInfo(),
      runtime: {
        node: process.version,
        platform: process.platform,
        modelId,
        threadId,
        workspaceRoot,
        controls: {
          speculativeRead: false,
          latencyTrace: true,
          thinkingLevel: 'low',
        },
      },
      scenarios: results,
      audit: auditReport,
      totals: {
        usage: readUsageFacts(
          await metricsInvoke('usageStats:range', {
            fromMs: runStartedAt,
            toMs: Date.now() + 60_000,
          }),
        ),
        thread: finalCapture.thread,
        latency: aggregateLatencyTurns(finalCapture.turns),
      },
      logs: {
        launcher: path.relative(process.cwd(), LAUNCH_LOG),
        usageDir: path.relative(process.cwd(), usageDir),
      },
    };
    fs.mkdirSync(path.dirname(options.outFile), { recursive: true });
    fs.writeFileSync(options.outFile, `${JSON.stringify(baseline, null, 2)}\n`, 'utf8');
    console.log(`baseline=${options.outFile}`);
    console.log(`scenarios=${results.map((result) => `${result.id}:${result.status}`).join(',')}`);
    if (isRecord(auditReport)) {
      console.log(`audit=${auditReport.ok === true ? 'pass' : 'fail'}`);
      if (Array.isArray(auditReport.checks)) {
        const failedChecks = auditReport.checks.filter(
          (entry) => isRecord(entry) && entry.ok === false,
        );
        if (failedChecks.length > 0) {
          console.log(`auditFailed=${failedChecks.map((entry) => asAuditName(entry)).join(',')}`);
        }
      }
    }
    for (const result of results) {
      const cache = result.latency.cache;
      console.log(
        `cache=${result.id}:blended=${cache.blendedHitRate ?? 'n/a'},` +
          `steady=${cache.steadyStateHitRate ?? 'n/a'},` +
          `cold=${cache.coldTurns},warm=${cache.warmTurns}`,
      );
    }
    if (results.some((result) => result.status === 'fail')) {
      process.exitCode = 1;
    }
  } finally {
    if (fixtureDir && !options.keep) {
      fs.rmSync(fixtureDir, { recursive: true, force: true });
    }
    if (appClient && threadId) {
      appClient.invoke('threads:delete', threadId).catch(() => undefined);
    }
    try {
      cdp?.ws.close();
    } catch {
      // CDP 已关闭时忽略。
    }
    killTree(launcher.pid);
  }
}

/** 捕获顶层异常并保证退出。 */
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
