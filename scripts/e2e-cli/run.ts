// info 编程 CLI 端到端编排入口：拉起调试会话 → 就绪探测 → 逐用例执行 → 报告落盘
// info 用法：pnpm test:e2e:cli [--no-launch] [--keep-app] [--case=CLI-C01]

import * as fs from 'fs';
import * as path from 'path';

import { AppLauncher } from '../e2e-browser/harness/appLauncher';
import {
  buildDefaultCases,
  runCliLaunchCase,
  type CliE2eCase,
  type CaseResult,
} from './cases/cliLaunch';

// info 命令行开关
const args = process.argv.slice(2);
const noLaunch = args.includes('--no-launch');
const keepApp = args.includes('--keep-app');
// info 用例过滤：--case=CLI-C01 仅跑指定用例
const caseArg = args.find((arg) => arg.startsWith('--case='));
const caseFilter = caseArg ? caseArg.slice('--case='.length) : '';

// info 产物目录（报告 + 工作目录，不入库）
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const artifactsDir = path.resolve(process.cwd(), `node_modules/.cache/yuna-e2e-cli/${stamp}`);

// info 单次运行汇总
interface RunSummary {
  startedAt: string;
  finishedAt: string;
  servePort: number;
  cases: CaseResult[];
}

// info 渲染 Markdown 报告
function renderMarkdown(summary: RunSummary): string {
  const lines: string[] = ['# 编程 CLI 端到端报告', ''];
  lines.push(`- 开始：${summary.startedAt}`);
  lines.push(`- 结束：${summary.finishedAt}`);
  lines.push(`- nodeServer 端口：${summary.servePort}`);
  lines.push('');
  for (const item of summary.cases) {
    lines.push(`## ${item.id} ${item.name} — ${item.status}（${item.durationMs}ms）`);
    for (const pass of item.passed) lines.push(`- ✅ ${pass}`);
    for (const fail of item.failed) lines.push(`- ❌ ${fail}`);
    if (item.evidence) {
      lines.push('');
      lines.push('```text');
      lines.push(item.evidence);
      lines.push('```');
    }
    lines.push('');
  }
  return lines.join('\n');
}

/** 运行全部（或过滤后）用例 */
async function main(): Promise<number> {
  fs.mkdirSync(artifactsDir, { recursive: true });
  const workDir = path.join(artifactsDir, 'workdir');
  fs.mkdirSync(workDir, { recursive: true });

  const launcher = new AppLauncher();
  const startedAt = new Date().toISOString();
  let servePort = 0;
  const results: CaseResult[] = [];

  try {
    // info 1. 拉起调试会话（或 attach 已运行实例）并等 ready.json
    if (!noLaunch) {
      console.log('[e2e-cli] 拉起 pnpm start:debug ...');
      await launcher.startDebug();
    }
    const ready = await launcher.waitReady();
    if (!launcher.isAlive(ready.pid)) {
      throw new Error(`主进程 pid=${ready.pid} 已退出，请检查 output-debug.txt`);
    }
    servePort = ready.servePort;
    console.log(`[e2e-cli] 应用就绪 servePort=${servePort} pid=${ready.pid}`);

    // info 2. 逐用例执行（每轮使用独立供应商账户 id，互不干扰）
    const cases: CliE2eCase[] = buildDefaultCases().filter(
      (item) => !caseFilter || item.id === caseFilter,
    );
    if (cases.length === 0) {
      throw new Error(`没有匹配的用例：${caseFilter}`);
    }
    for (const [index, item] of cases.entries()) {
      console.log(`[e2e-cli] 执行 ${item.id} ${item.name}`);
      const result = await runCliLaunchCase(item, {
        servePort,
        workDir,
        providerId: `e2e-cli-provider-${index + 1}`,
      });
      results.push(result);
      console.log(`[e2e-cli] ${item.id} ${result.status}（${result.durationMs}ms）`);
      for (const fail of result.failed) console.log(`  ❌ ${fail}`);
    }
  } finally {
    // info 3. 默认收尾进程树，--keep-app 保留现场排查
    if (!keepApp) {
      await launcher.stop();
    }
  }

  // info 4. 报告落盘
  const summary: RunSummary = {
    startedAt,
    finishedAt: new Date().toISOString(),
    servePort,
    cases: results,
  };
  const jsonPath = path.join(artifactsDir, 'report.json');
  const mdPath = path.join(artifactsDir, 'report.md');
  fs.writeFileSync(jsonPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
  fs.writeFileSync(mdPath, `${renderMarkdown(summary)}\n`, 'utf8');
  console.log(`[e2e-cli] 报告：${mdPath}`);

  return results.every((item) => item.status === 'PASS') ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    console.error('[e2e-cli] 编排失败：', error);
    process.exit(1);
  });
