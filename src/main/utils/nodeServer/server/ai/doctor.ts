// info 诊断引擎 nodeServer 通道：运行 / 轮询状态 / 一键修复

import path from 'node:path';

import { app } from 'electron';

import type {
  DoctorBundleExportResult,
  DoctorFixResult,
  DoctorReportExportResult,
  DoctorRunResult,
  DoctorState,
  DoctorTier,
} from '../../../../../shared/types/doctor';
import { isDoctorFixRequest } from '../../../../../shared/utils/doctor';
import { exportDoctorDiagnosticBundle } from '../../../diagnostics/doctor/diagnosticBundle';
import { formatDoctorReportMarkdown, sanitizeDoctorReport } from '../../../diagnostics/doctor/reportCore';
import { doctorService } from '../../../diagnostics/doctor/service';

// info 启动一次诊断（quick 快扫；运行中重复调用返回 busy + 可取消的 runId）
export async function runDoctorHandler({
  requestBody,
}: {
  requestBody: { body: { tier?: DoctorTier } };
}): Promise<{ data: DoctorRunResult }> {
  const tier = requestBody?.body?.tier === 'live' ? 'live' : 'quick';
  return { data: await doctorService.run(tier) };
}

// info 轮询诊断状态机（运行期间渲染层以固定间隔读取进度）
export async function getDoctorStateHandler(): Promise<{ data: DoctorState }> {
  return { data: doctorService.getState() };
}

// info 取消进行中的诊断
export async function cancelDoctorHandler({
  requestBody,
}: {
  requestBody: { body: { runId: string } };
}): Promise<{ data: { status: 'canceled' | 'not_running' } }> {
  const runId = requestBody?.body?.runId;
  return { data: doctorService.cancel(runId) };
}

// info 执行修复：共享层守卫过滤非法请求，服务层三重防护拒绝过期结论
export async function fixDoctorHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}): Promise<{ data: DoctorFixResult }> {
  const body = requestBody?.body;
  if (!isDoctorFixRequest(body)) {
    return { data: { status: 'stale', reason: 'finding_changed' } };
  }
  return { data: await doctorService.fix(body) };
}

// info 读取可选 runId（缺省表示取最近一次完成报告）
function readRunId(body: unknown): string | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const runId = (body as { runId?: unknown }).runId;
  return typeof runId === 'string' && runId.length > 0 ? runId : undefined;
}

// info 导出脱敏报告文本（供复制/外发；local_only 证据不进入结果）
export async function exportDoctorReportHandler({
  requestBody,
}: {
  requestBody: { body?: unknown };
}): Promise<{ data: DoctorReportExportResult }> {
  const report = doctorService.getCompletedReport(readRunId(requestBody?.body));
  if (!report) return { data: { status: 'missing_report' } };
  const sanitized = sanitizeDoctorReport(report);
  return {
    data: {
      status: 'ok',
      text: JSON.stringify(sanitized, null, 2),
      markdown: formatDoctorReportMarkdown(sanitized),
    },
  };
}

// info 导出诊断包（复用调试包归档；报告已脱敏，落盘到 userData/runtime-debug）
export async function exportDoctorBundleHandler({
  requestBody,
}: {
  requestBody: { body?: unknown };
}): Promise<{ data: DoctorBundleExportResult }> {
  const report = doctorService.getCompletedReport(readRunId(requestBody?.body));
  if (!report) return { data: { status: 'missing_report' } };
  const result = await exportDoctorDiagnosticBundle({
    report,
    dir: path.join(app.getPath('userData'), 'runtime-debug'),
  });
  if (!result.path) {
    return { data: { status: 'failed', message: result.warnings.join('；') || '归档失败' } };
  }
  return { data: { status: 'exported', path: result.path, files: result.files } };
}
