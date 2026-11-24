// info 桌面下载中心实机验收入口：pnpm exec tsx scripts/e2e-desktop/run.ts [--skip-onboarding] [--only=desktop|onboarding]
import path from 'node:path';
import { runDesktopPhase } from './desktop';
import { runOnboardingPhase } from './onboarding';
import { writeReport } from './report';
import type { AcceptanceReport } from './types';

// info 解析命令行参数
function readArgs(): { only: 'all' | 'desktop' | 'onboarding' } {
  const args = process.argv.slice(2);
  const onlyArg = args.find((arg) => arg.startsWith('--only='));
  const only = onlyArg?.split('=')[1];
  if (args.includes('--skip-onboarding')) {
    return { only: 'desktop' };
  }
  return { only: only === 'desktop' || only === 'onboarding' ? only : 'all' };
}

// info 生成时间戳目录名
function buildStamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

// info 主流程
async function main(): Promise<number> {
  const { only } = readArgs();
  const startedAt = new Date().toISOString();
  const artifactsDir = path.resolve(
    process.cwd(),
    'node_modules/.cache/yuna-desktop-acceptance',
    buildStamp(),
  );
  const report: AcceptanceReport = {
    startedAt,
    finishedAt: '',
    artifactsDir,
    host: { platform: process.platform, node: process.version },
    phases: [],
  };
  if (only === 'all' || only === 'onboarding') {
    console.log('[desktop-acceptance] 开始下载中心内联引导验收...');
    report.phases.push(await runOnboardingPhase(artifactsDir));
  }
  if (only === 'all' || only === 'desktop') {
    console.log('[desktop-acceptance] 开始下载中心桌面验收...');
    report.phases.push(await runDesktopPhase(artifactsDir));
  }
  report.finishedAt = new Date().toISOString();
  const output = writeReport(report);
  console.log(`[desktop-acceptance] JSON: ${output.jsonPath}`);
  console.log(`[desktop-acceptance] Markdown: ${output.markdownPath}`);
  for (const phase of report.phases) {
    console.log(`[desktop-acceptance] ${phase.name}: ${phase.status.toUpperCase()}`);
    for (const check of phase.checks) {
      const detail = String(check.detail ?? '');
      console.log(`  - ${check.passed ? 'PASS' : 'FAIL'} ${check.name}: ${detail.slice(0, 180)}`);
    }
    if (phase.error) {
      console.log(`  ! ${phase.error.slice(0, 400)}`);
    }
  }
  return report.phases.every((phase) => phase.status === 'pass') ? 0 : 1;
}

// info 错误兜底并退出
main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    console.error('[desktop-acceptance] fatal', error);
    process.exit(1);
  });
