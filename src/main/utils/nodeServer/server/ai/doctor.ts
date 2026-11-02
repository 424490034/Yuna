// info 诊断引擎 nodeServer 通道：运行 / 轮询状态 / 一键修复

import type {
  DoctorFixResult,
  DoctorRunResult,
  DoctorState,
  DoctorTier,
} from '../../../../../shared/types/doctor';
import { isDoctorFixRequest } from '../../../../../shared/utils/doctor';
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
