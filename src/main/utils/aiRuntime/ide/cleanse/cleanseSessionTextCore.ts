/**
 * 会话流文本通道：把运行结论与缺失检查器清单渲染为可回看文本
 * 事件通道只服务实时卡片，本通道负责重载后的持久结论。
 */
import type { CleanseSkippedChecker } from './cleanseTypes';
import type { CleanseReport } from './reportCore';
import type { CleanseDiagnostic } from './types';

/** 诊断定位文本（缺文件显示项目级占位） */
function formatLocation(diagnostic: CleanseDiagnostic): string {
  const line = diagnostic.line ? `:${diagnostic.line}` : '';
  return diagnostic.file ? `${diagnostic.file}${line}` : '<project>';
}

/** 缺失检查器提示行（无缺失返回空数组） */
export function describeSkippedCheckers(skipped: readonly CleanseSkippedChecker[]): string[] {
  if (skipped.length === 0) return [];
  return ['跳过的检查器：', ...skipped.map(item => `- ${item.label}（${item.reason}）`)];
}

/**
 * 构建完成态会话文本（结论汇总 + 残留明细前 10 条 + 缺失检查器提示）
 *
 * @param runId 运行 id
 * @param report 终态汇总
 * @param skipped 缺失检查器清单
 * @returns 会话流文本
 */
export function buildCleanseReportText(
  runId: string,
  report: CleanseReport,
  skipped: readonly CleanseSkippedChecker[] = [],
): string {
  const skippedTotal = skipped.length + report.totalSkipped;
  const statusLabel = report.status === 'clean' ? '全部通过' : report.status === 'aborted' ? '已取消' : '仍有残留';
  const lines = [
    `清理修复已完成（运行 ${runId}）`,
    `状态：${statusLabel}；轮次 ${report.rounds}；初始诊断 ${report.totalInitial} 项；已修复 ${report.totalRepaired} 项；未修复 ${report.totalRemaining} 项；跳过 ${skippedTotal} 项`,
    ...describeSkippedCheckers(skipped),
  ];
  if (report.totalSkipped > 0) {
    lines.push(`无法定位到行（未派发）：${report.totalSkipped} 项`);
  }
  for (const diagnostic of report.remainingDiagnostics.slice(0, 10)) {
    lines.push(`- ${formatLocation(diagnostic)} ${diagnostic.rule ?? diagnostic.checker}: ${diagnostic.message}`);
  }
  if (report.failureContexts.length > 0) {
    lines.push('失败上下文：');
    for (const failure of report.failureContexts.slice(0, 5)) {
      const target = failure.stage === 'repair' ? `批次 ${failure.batchIndex ?? '?'}` : `验证 ${failure.checker ?? '?'}`;
      lines.push(`- [${target}] ${failure.error}`);
    }
  }
  return lines.join('\n');
}
