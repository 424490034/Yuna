// info E2E 编排入口：拉起 start:debug → 就绪探测 → fixture/Mock 播种 → L1（Mock 脚本）/L2（真实模型）→ 报告
// 用法：pnpm test:e2e:browser [--l2] [--no-launch] [--keep-app]
import * as fs from 'fs';
import * as path from 'path';
import { AppLauncher } from './harness/appLauncher';
import {
  seedMockProvider,
  updateSettings,
  createAiSession,
  listProviderAccounts,
} from './harness/client';
import {
  startFixtureServer,
  fixtureBaseUrl,
  resetMockAndState,
} from './harness/fixtureServer';
import { AppDriver } from './harness/driver';
import { buildL1Cases, probeApprovalMode, diagnosisContext, type CaseCtx, type CaseResult } from './cases/l1';
import { buildL2Cases, runL2Case } from './cases/l2';
import { writeReports, type ReportCase } from './report';

// info 解析命令行开关
const args = process.argv.slice(2);
const includeL2 = args.includes('--l2');
const noLaunch = args.includes('--no-launch');
const keepApp = args.includes('--keep-app');
// info 用例过滤：E2E_CASES=C01,C07 仅跑指定 L1 用例（调试期快速迭代）
const caseFilter = process.env.E2E_CASES
  ? new Set(process.env.E2E_CASES.split(',').map((s) => s.trim()))
  : null;
// info L2 用例过滤：E2E_L2_CASES=R4 仅跑指定真实模型用例（调试期快速迭代）
const l2CaseFilter = process.env.E2E_L2_CASES
  ? new Set(process.env.E2E_L2_CASES.split(',').map((s) => s.trim()))
  : null;

// info 产物目录（报告 + 截图证据，不入库）
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const artifactsDir = path.resolve(process.cwd(), `node_modules/.cache/yuna-e2e/${stamp}`);
fs.mkdirSync(artifactsDir, { recursive: true });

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
      throw new Error(`主进程 pid=${ready.pid} 已退出，请检查 e2e-debug 调试日志`);
    }
    console.log(`[e2e] 应用就绪 servePort=${ready.servePort} cdpPort=${ready.cdpPort} pid=${ready.pid}`);

    // info 2. fixture 三合一服务（页面 / 副作用记录 / Mock LLM）
    await startFixtureServer();
    const fixBase = fixtureBaseUrl();
    console.log(`[e2e] fixture 服务 ${fixBase}`);

    // info 3. 播种 Mock Provider 并把 Edge homeUrl 指向 fixture 首页
    await seedMockProvider(ready.servePort, fixBase);
    await updateSettings(ready.servePort, { homeUrl: `${fixBase}/form` });

    // info 4. CDP 连接，确保 fixture 视图加载，再确定性创建 AI 会话
    await driver.connect(ready.cdpPort);
    // info 清理 Composer 跨运行残留（草稿缓存/跟进队列），避免上一轮输入被本轮恢复提交
    await driver.clearComposerState();
    await driver.ensureView(fixBase);
    // info 用例执行前最后一次补挂 dialog 监听（webview guest page 可能在 ensureView 尾段才 attach）
    driver.rehookDialogSuppression();
    const conversationId = await createAiSession(ready.servePort, 'E2E');
    // info 读取真实 Edge 标签页 id 作为视图路由键（webview 元素 id 为 edge-webview-<tabId>）
    const edgeTabId = await driver.getActiveTabId();
    console.log(`[e2e] 视图与会话就绪 conversationId=${conversationId} tabId=${edgeTabId ?? '未找到'}`);

    // info 5. 审批模式贯通探测
    resetMockAndState();
    const approveMode = await probeApprovalMode(ready.servePort, conversationId, edgeTabId ?? undefined);
    console.log(`[e2e] 审批模式=${approveMode}`);

    const ctx: CaseCtx = {
      servePort: ready.servePort,
      driver,
      conversationId,
      tabId: edgeTabId ?? undefined,
      fixBase,
      permissionMode: 'auto',
      approveMode,
      artifactsDir,
    };

    const results: ReportCase[] = [];

    // info 6. L1 全量工具用例（确定性脚本；支持 E2E_CASES 过滤）
    for (const item of buildL1Cases()) {
      if (caseFilter && !caseFilter.has(item.id)) continue;
      process.stdout.write(`[e2e][L1] ${item.id} ${item.name} ... `);
      resetMockAndState();
      let r: Omit<CaseResult, 'name'>;
      try {
        r = await item.run(ctx);
      } catch (err) {
        r = {
          id: item.id,
          status: 'FAIL',
          durationMs: 0,
          failures: [err instanceof Error ? err.message : String(err)],
          evidence: '',
          cursor: -1,
        };
      }
      results.push({ ...r, name: item.name, level: 'L1' });
      console.log(r.status);
    }

    // info 7. L2 真实模型冒烟用例（可选；显式选择已配置 API key 的真实模型账户）
    if (includeL2) {
      const snapshot = await listProviderAccounts(ready.servePort);
      // info status 列表带 hasKey，账户本身不带 → 先建 id→hasKey 映射
      const hasKeyMap = new Map(snapshot.statuses.map((s) => [s.id ?? '', s.hasKey === true]));
      // info 候选 = 非 mock、已启用、已配置 API key 且已配置模型的账户（isDefault 优先）
      // info 注意：auth-profiles 发现的幽灵 provider 可能 hasKey=true 但 model 为空，无法发起对话
      const candidates = snapshot.accounts.filter(
        (x) =>
          x.enabled &&
          x.id !== 'e2e-mock' &&
          hasKeyMap.get(x.id) === true &&
          !!x.model?.trim(),
      );
      const realAccount =
        candidates.find((x) => x.isDefault) ?? candidates[0];
      if (!realAccount) {
        throw new Error(
          'L2 需要至少一个非 mock、已启用、已配置 API key 且已配置模型的账户，请在模型设置中配置',
        );
      }
      console.log(`[e2e] L2 真实模型账户=${realAccount.id} (${realAccount.label ?? ''} ${realAccount.model ?? ''})`);
      for (const def of buildL2Cases()) {
        if (l2CaseFilter && !l2CaseFilter.has(def.id)) continue;
        process.stdout.write(`[e2e][L2] ${def.id} ${def.name} ... `);
        resetMockAndState();
        const r = await runL2Case(ctx, def, realAccount.id);
        results.push({ ...r, level: 'L2' });
        console.log(r.status);
      }
    } else {
      console.log('[e2e] 未指定 --l2，跳过真实模型冒烟');
    }

    // info 8. 报告落盘
    const hasFail = results.some((c) => c.status === 'FAIL' || c.status === 'WARN-FAIL');
    const reportInput = {
      startedAt: stamp,
      finishedAt: new Date().toISOString(),
      approveMode,
      servePort: ready.servePort,
      cdpPort: ready.cdpPort,
      cases: results,
      diagnosis: hasFail ? diagnosisContext() : undefined,
    };
    const { jsonPath, mdPath } = writeReports(reportInput, artifactsDir);
    console.log(`[e2e] 报告已生成：\n  - ${mdPath}\n  - ${jsonPath}\n  - 产物目录 ${artifactsDir}`);

    failed = hasFail;
  } catch (err) {
    failed = true;
    console.error('[e2e] 编排失败:', err instanceof Error ? err.stack ?? err.message : err);
  } finally {
    await driver.close();
    if (!noLaunch && !keepApp) {
      await launcher.stop();
    }
  }

  return failed ? 1 : 0;
}

void main().then((code) => process.exit(code));
