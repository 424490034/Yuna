// 13 步升级冒烟入口：按序执行、输出 pass/fail/skip、失败取证与清理
import fs from 'node:fs';
import path from 'node:path';
import { STEPS } from './steps/index.mjs';
import { sendAndWait } from './lib/chat.mjs';
import { closeCdp, evaluate, waitForApp } from './lib/cdp.mjs';
import { createFixtureWorkspace, removeFixtureWorkspace } from './lib/fixtures.mjs';
import { startSmokeMockServer } from './lib/mock-server.mjs';
import { configureMockModel, createRpc } from './lib/rpc.mjs';
import {
  executeStep,
  parseArgs,
  printHelp,
  printResults,
  printSteps,
  skipResult,
} from './lib/runner.mjs';
import { OUT_DIR, PORTS, connectIde, launchIde, stopRuntime, waitReady } from './lib/runtime.mjs';
import { nowIso, toMessage } from './lib/util.mjs';

/** 构建运行上下文 */
function buildContext(options) {
  // 可变运行态
  const runtime = {
    cdp: options.cdp,
    launcher: options.launcher,
    ready: options.ready,
    ports: PORTS,
  };
  // 上下文对象
  const ctx = {
    runtime,
    rpc: options.rpc,
    fixture: options.fixture,
    servePort: options.ready.servePort,
    ports: PORTS,
    modelId: 'e2e-mock',
    threadId: '',
    outDir: OUT_DIR,
    reconnectCdp: async () => {
      closeCdp(runtime.cdp);
      // 重连后的会话
      const next = await connectIde(options.ready.cdpPort);
      runtime.cdp = next;
      return next;
    },
    send: (prompt, sendOptions = {}) =>
      sendAndWait({
        rpc: options.rpc,
        threadId: ctx.threadId,
        modelId: ctx.modelId,
        prompt,
        ...sendOptions,
      }),
  };
  return ctx;
}

/** 启动准备，成功后将运行态写入 state */
async function prepareRuntime(state, fixture, mock) {
  // 调试实例
  const launcher = await launchIde({ outDir: OUT_DIR, ports: PORTS });
  state.launcher = launcher;
  // 就绪信息
  const ready = await waitReady(launcher);
  // CDP 会话
  const cdp = await connectIde(ready.cdpPort);
  state.cdp = cdp;
  // RPC 客户端
  // info 读取窗口身份，终端/审批等 RPC 需要
  const winIdValue = await evaluate(cdp, `new URLSearchParams(location.search).get('yunaWinId') ?? ''`).catch(() => '');
  const winId = typeof winIdValue === 'string' ? winIdValue : '';
  // RPC 客户端
  const rpc = createRpc({ servePort: ready.servePort, winId });
  // 上下文
  const ctx = buildContext({ cdp, launcher, ready, fixture, rpc });
  state.runtime = ctx.runtime;
  state.ctx = ctx;
  await configureMockModel(ready.servePort, mock.baseUrl);
  await waitForApp(cdp, 60_000);
}

/** 主流程 */
async function main() {
  // 命令行参数
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }
  if (options.list) {
    printSteps();
    return;
  }

  // 开始时间
  const startedAt = nowIso();
  // 步骤结果
  const results = [];
  // 运行态
  let runtime = null;
  // 上下文
  let ctx = null;
  // 部分启动状态（用于中途失败时清理）
  const state = { launcher: null, cdp: null, runtime: null, ctx: null };
  // 夹具
  let fixture = null;
  // Mock 服务
  let mock = null;
  // 启动准备错误
  let prepareError = null;

  fs.mkdirSync(OUT_DIR, { recursive: true });
  try {
    fixture = createFixtureWorkspace(OUT_DIR);
    mock = await startSmokeMockServer({
      preferredPort: 14113,
      workspaceRoot: fixture.root,
      logFile: path.join(OUT_DIR, 'mock-requests.log'),
    });
    // 启动结果
    await prepareRuntime(state, fixture, mock);
    runtime = state.runtime;
    ctx = state.ctx;
  } catch (error) {
    prepareError = error;
  }

  if (prepareError) {
    results.push({
      id: 1,
      name: STEPS[0].name,
      status: 'fail',
      summary: toMessage(prepareError),
      details: [],
      artifacts: [],
      manualSteps: [],
      error: toMessage(prepareError),
      durationMs: 0,
    });
    for (const step of STEPS.slice(1)) {
      results.push(skipResult(step, `启动准备失败: ${toMessage(prepareError)}`));
    }
  } else {
    for (const step of STEPS) {
      if (results.some((item) => item.status === 'fail' && item.id === 1)) {
        results.push(skipResult(step, `步骤 1 启动失败: ${results[0].summary}`));
        continue;
      }
      // 单步结果
      const result = await executeStep(step, ctx);
      results.push(result);
    }
  }

  // 清理结果
  const cleanup = await stopRuntime({
    cdp: runtime?.cdp ?? state.cdp ?? undefined,
    launcher: runtime?.launcher ?? state.launcher ?? undefined,
    ports: PORTS,
  });
  if (mock) {
    await mock.close().catch(() => undefined);
  }
  if (fixture && !options.keep) {
    removeFixtureWorkspace(fixture.root);
  }

  // 汇总状态
  const failed = results.some((result) => result.status === 'fail');
  const skipped = results.some((result) => result.status === 'skip');
  const status = failed ? 'fail' : skipped ? 'skipped' : 'pass';
  // 报告路径
  const reportPath = path.join(OUT_DIR, 'report.json');
  // 报告内容
  const report = {
    schemaVersion: 1,
    startedAt,
    finishedAt: nowIso(),
    status,
    ports: PORTS,
    workspaceRoot: fixture?.root ?? '',
    modelId: 'e2e-mock',
    results,
    cleanup,
    artifacts: {
      report: reportPath,
      launchLog: path.join(OUT_DIR, 'vite.log'),
      mockRequests: path.join(OUT_DIR, 'mock-requests.log'),
    },
  };
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  printResults(results, reportPath, cleanup);
  process.exitCode = failed || !cleanup.ok ? 1 : 0;
}

main().catch((error) => {
  console.error(toMessage(error));
  process.exitCode = 1;
});
