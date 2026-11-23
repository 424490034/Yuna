// info 原生浏览器 E2E 编排：拉起调试 → fixture/Mock 模型 → Edge 原生视图 → browser_control 用例 → 报告
// 用法：pnpm test:e2e:browser [--no-launch] [--keep-app]
import * as fs from 'fs';
import * as path from 'path';
import { AppLauncher } from './harness/appLauncher';
import {
  configureMockIdeModel,
  ideRpc,
  updateSettings,
} from './harness/client';
import { startFixtureServer, fixtureBaseUrl } from './harness/fixtureServer';
import { AppDriver } from './harness/driver';
import { buildBrowserCases } from './cases/browserControl';
import { writeReports, type ReportCase } from './report';

// info 解析命令行开关
const args = process.argv.slice(2);
const noLaunch = args.includes('--no-launch');
const keepApp = args.includes('--keep-app');

// info 产物目录（报告 + 截图证据，不入库）
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const artifactsDir = path.resolve(
  process.cwd(),
  `node_modules/.cache/yuna-e2e/${stamp}`,
);
fs.mkdirSync(artifactsDir, { recursive: true });

// info 编排主流程
async function main(): Promise<number> {
  const launcher = new AppLauncher();
  const driver = new AppDriver();
  let failed = false;

  try {
    // info 1. 拉起调试会话（或 attach 已运行实例）并等待 ready.json pid 稳定
    if (!noLaunch) {
      console.log('[e2e] 拉起 pnpm start:debug ...');
      await launcher.startDebug();
    }
    const ready = await launcher.waitReady();
    if (!launcher.isAlive(ready.pid)) {
      throw new Error(
        `主进程 pid=${ready.pid} 已退出，请检查 e2e-debug 调试日志`,
      );
    }
    console.log(
      `[e2e] 应用就绪 servePort=${ready.servePort} cdpPort=${ready.cdpPort} pid=${ready.pid}`,
    );

    // info 2. fixture 三合一服务（页面 / 副作用记录 / Mock LLM）
    await startFixtureServer();
    const fixBase = fixtureBaseUrl();
    console.log(`[e2e] fixture 服务 ${fixBase}`);
    await configureMockIdeModel(ready.servePort, fixBase);

    // info 3. Edge 首页指向 fixture 表单页
    await updateSettings(ready.servePort, { homeUrl: `${fixBase}/form` });

    // info 4. CDP 连接 Edge 窗口并等待原生视图加载完成
    await driver.connect(ready.cdpPort);
    await driver.clearComposerState();
    await driver.ensureView(fixBase);
    const yunaWinId = driver.getYunaWinId();
    if (!yunaWinId) {
      throw new Error(
        'Edge 窗口 URL 缺少 yunaWinId，无法按窗口作用域发起 IDE 对话',
      );
    }

    // info 5. 创建 Edge 来源线程（browser_control 分流到 Edge 窗口）
    const scoped = await ideRpc<{ id?: string }>(
      ready.servePort,
      'threads:createScoped',
      [process.cwd()],
      yunaWinId,
    );
    const threadId = scoped.id;
    if (!threadId) {
      throw new Error('threads:createScoped 未返回线程 id');
    }
    console.log(`[e2e] 线程就绪 threadId=${threadId} yunaWinId=${yunaWinId}`);

    // info 6. 顺序执行 browser_control 用例
    const ctx = {
      servePort: ready.servePort,
      driver,
      threadId,
      yunaWinId,
      fixBase,
      artifactsDir,
    };
    const results: ReportCase[] = [];
    for (const item of buildBrowserCases()) {
      process.stdout.write(`[e2e][L1] ${item.id} ${item.name} ... `);
      const result = await item.run(ctx);
      results.push({ ...result, level: 'L1' });
      console.log(result.status);
    }

    // info 7. 报告落盘
    const hasFail = results.some((item) => item.status !== 'PASS');
    const { jsonPath, mdPath } = writeReports(
      {
        startedAt: stamp,
        finishedAt: new Date().toISOString(),
        approveMode: 'browser_control',
        servePort: ready.servePort,
        cdpPort: ready.cdpPort,
        cases: results,
      },
      artifactsDir,
    );
    console.log(
      `[e2e] 报告已生成：\n  - ${mdPath}\n  - ${jsonPath}\n  - 产物目录 ${artifactsDir}`,
    );
    failed = hasFail;
  } catch (err) {
    failed = true;
    console.error(
      '[e2e] 编排失败:',
      err instanceof Error ? (err.stack ?? err.message) : err,
    );
  } finally {
    await driver.close();
    if (!noLaunch && !keepApp) {
      await launcher.stop();
    }
  }

  return failed ? 1 : 0;
}

void main().then((code) => process.exit(code));
