/** 六期 Wave 0 X1 基线采集入口：真实启动 IDE，运行场景并落盘 JSON。 */
import fs from 'node:fs';
import path from 'node:path';
import { createAppClient, createNodeServerInvoker } from './client';
import {
  aggregateLatencyTurns,
  readUsageFacts,
} from './metrics';
import { CACHE_DIR, LAUNCH_LOG, connectCdp, killTree, launchIde, sleep, waitReady } from './runtime';
import {
  SUPPORTED_SCENARIO_IDS,
  runScenarios,
} from './scenarios';
import {
  prepareAuxProbe,
  type AuxProbeContext,
} from './auxProbe';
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
import { createCapture, createScenarioDeps } from './wiring';

/** 执行完整基线采集。 */
async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }
  const invalid = options.scenarioIds.filter(
    (id) => !SUPPORTED_SCENARIO_IDS.includes(id as (typeof SUPPORTED_SCENARIO_IDS)[number]),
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
  let auxProbe: AuxProbeContext | undefined;
  // info S6 依赖真实本地端点：先起探针服务，再把账户写入调试 userData 供模型解析链读取
  if (options.scenarioIds.includes('auxservice')) {
    const userDataDir = path.resolve('node_modules/.cache/yuna-debug-userdata-omp-baseline');
    auxProbe = (await prepareAuxProbe(userDataDir)) ?? undefined;
    if (auxProbe) {
      console.log(`auxProbe=${auxProbe.accountId}:${auxProbe.port} entry=${auxProbe.entryId}`);
    }
  }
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
    const capture = createCapture({
      metricsInvoke,
      threadId,
      runStartedAt,
      debug: options.debug,
    });
    const deps = createScenarioDeps({
      app,
      capture,
      threadId,
      fixtureDir,
      workspaceRoot,
      ...(auxProbe ? { auxProbe } : {}),
    });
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
          console.log(
            `auditFailed=${failedChecks
              .map((entry) =>
                isRecord(entry) && typeof entry.name === 'string' ? entry.name : 'unknown',
              )
              .join(',')}`,
          );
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
    if (auxProbe) {
      try {
        auxProbe.restore();
      } finally {
        await auxProbe.close();
      }
    }
    killTree(launcher.pid);
  }
}

/** 捕获顶层异常并保证退出。 */
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
