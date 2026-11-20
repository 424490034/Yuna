// info 诊断报告导出纯逻辑：过滤 local_only 证据、脱敏字符串、生成可交付 Markdown

import type {
  DoctorCheckResult,
  DoctorDetail,
  DoctorEvidenceItem,
  DoctorReport,
} from '../../../../shared/types/doctor';
import { redactCredentials } from '../../aiRuntime/core/credentialPatternsCore';

/** 脱敏字符串值 */
function redactText(value: string): string {
  return redactCredentials(value).text;
}

/** 证据值脱敏（仅字符串需要） */
function redactEvidenceValue(value: string | number | boolean): string | number | boolean {
  return typeof value === 'string' ? redactText(value) : value;
}

/** 详情参数脱敏（字符串逐个处理） */
function sanitizeDetail(detail: DoctorDetail): DoctorDetail {
  if (!detail.params) return detail;
  const params = Object.fromEntries(
    Object.entries(detail.params).map(([key, value]) => [key, typeof value === 'string' ? redactText(value) : value]),
  );
  return { ...detail, params };
}

/** 过滤不可导出的证据并脱敏 */
function sanitizeEvidence(
  evidence: readonly DoctorEvidenceItem[] | undefined,
): DoctorEvidenceItem[] | undefined {
  if (!evidence || evidence.length === 0) return undefined;
  const publicItems = evidence
    .filter((item) => item.dataClass === 'public')
    .map((item) => ({ ...item, value: redactEvidenceValue(item.value) }));
  return publicItems.length > 0 ? publicItems : undefined;
}

/** 单条结论脱敏（按状态收窄，避免联合类型误合并） */
function sanitizeResult(result: DoctorCheckResult): DoctorCheckResult {
  const evidence = sanitizeEvidence(result.evidence);
  const withEvidence = evidence ? { evidence } : {};
  switch (result.status) {
    case 'pass':
      return {
        id: result.id,
        status: 'pass',
        durationMs: result.durationMs,
        ...(result.detail ? { detail: sanitizeDetail(result.detail) } : {}),
        ...withEvidence,
      };
    case 'skip':
      if ('skippedBy' in result) {
        return { id: result.id, status: 'skip', skippedBy: result.skippedBy, durationMs: result.durationMs, ...withEvidence };
      }
      return {
        id: result.id,
        status: 'skip',
        durationMs: result.durationMs,
        detail: sanitizeDetail(result.detail),
        ...withEvidence,
      };
    case 'warn':
    case 'fail':
      return {
        id: result.id,
        status: result.status,
        attribution: result.attribution,
        detail: sanitizeDetail(result.detail),
        actions: result.actions,
        durationMs: result.durationMs,
        ...withEvidence,
      };
    default:
      return {
        id: result.id,
        status: 'error',
        message: redactText(result.message),
        durationMs: result.durationMs,
        ...withEvidence,
      };
  }
}

/** 生成可外发/落盘的诊断报告（报告 ID 与基础信息保留） */
export function sanitizeDoctorReport(report: DoctorReport): DoctorReport {
  return { ...report, results: report.results.map(sanitizeResult) };
}

/** 详情转一行文本 */
function detailLine(result: DoctorCheckResult): string | undefined {
  if ('detail' in result && result.detail) {
    const params = result.detail.params
      ? ` ${Object.entries(result.detail.params)
          .map(([key, value]) => `${key}=${String(value)}`)
          .join(' ')}`
      : '';
    return `detail=${result.detail.variant}${params}`;
  }
  if (result.status === 'error') return `error=${result.message}`;
  if (result.status === 'skip' && 'skippedBy' in result) return `skippedBy=${result.skippedBy}`;
  return undefined;
}

/** 生成可交付的 Markdown 诊断报告 */
export function formatDoctorReportMarkdown(report: DoctorReport): string {
  const lines: string[] = [
    '# 诊断报告',
    '',
    `- 报告 ID：${report.runId}`,
    `- 层级：${report.tier}`,
    `- 应用版本：${report.basics.version}`,
    `- 平台：${report.basics.platform} ${report.basics.arch}`,
    `- 开始：${report.startedAt}`,
    `- 结束：${report.finishedAt}`,
    `- 汇总：pass=${report.summary.pass} warn=${report.summary.warn} fail=${report.summary.fail} skip=${report.summary.skip} error=${report.summary.error}`,
    '',
  ];
  for (const result of report.results) {
    lines.push(`## ${result.id}（${result.status}）`, '');
    const detail = detailLine(result);
    if (detail) lines.push(`- ${detail}`);
    for (const item of result.evidence ?? []) {
      lines.push(`- 证据 ${item.key}=${String(item.value)}`);
    }
    if ('actions' in result) {
      for (const action of result.actions) {
        lines.push(
          action.kind === 'fix'
            ? `- 建议修复：${action.fixId}${action.target ? `（${action.target}）` : ''}`
            : `- 建议跳转：${action.target}`,
        );
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}
