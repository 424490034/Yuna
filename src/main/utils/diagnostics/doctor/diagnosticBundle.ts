// info 诊断包导出：复用调试包归档链路，把脱敏诊断报告装入 tar.gz（可交付）

import type { DoctorReport } from '../../../../shared/types/doctor';
import { buildDebugBundle } from '../../aiRuntime/core/debugBundleCore';
import {
  createDebugBundleArchive,
  type DebugBundleArchiveResult,
} from '../../aiRuntime/core/debugBundleArchive';
import { formatDoctorReportMarkdown, sanitizeDoctorReport } from './reportCore';

/** 诊断包导出入参 */
export interface ExportDoctorDiagnosticBundleInput {
  /** 原始诊断报告 */
  readonly report: DoctorReport;
  /** 输出目录 */
  readonly dir: string;
  /** 当前时间（可注入） */
  readonly now?: () => number;
}

/** 导出诊断包：报告先脱敏，再复用调试包归档（环境/系统/调试包 + 报告 JSON/Markdown） */
export async function exportDoctorDiagnosticBundle(
  input: ExportDoctorDiagnosticBundleInput,
): Promise<DebugBundleArchiveResult> {
  const report = sanitizeDoctorReport(input.report);
  const markdown = formatDoctorReportMarkdown(report);
  const bundle = buildDebugBundle(
    {
      versions: { app: report.basics.version, node: process.version },
      environment: { platform: process.platform, arch: process.arch },
      doctor: report,
      notes: [`runId=${report.runId}`, 'source=doctor'],
    },
    input.now,
  );
  return createDebugBundleArchive({
    dir: input.dir,
    threadId: `doctor-${report.runId}`,
    bundle,
    extraFiles: {
      'doctor-report.json': JSON.stringify(report, null, 2),
      'doctor-report.md': markdown,
    },
    ...(input.now ? { now: input.now } : {}),
  });
}
