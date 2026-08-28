// info Hermes Dashboard 托管服务 handler（start/stop/get_status）
// info 渲染层经 nodeServer 调用，启动成功返回 url，由渲染层以系统浏览器打开

import type {
  HermesDashboardStatusResult,
} from '../../../../../../shared/types/codeCli';
import {
  getHermesDashboardStatus,
  startHermesDashboard,
  stopHermesDashboard,
} from '../../../../aiRuntime/codeCli/hermesDashboard/service';

// info 启动 Hermes Dashboard（使用 ~/.hermes 默认配置，成功返回可用 URL）
export async function startHermesDashboardHandler(): Promise<{
  data: { success: boolean; url?: string; reason?: string; message?: string };
}> {
  const result = await startHermesDashboard();
  if (result.success) return { data: { success: true, url: result.url } };
  return {
    data: {
      success: false,
      reason: result.reason,
      message: result.message,
    },
  };
}

// info 停止 Hermes Dashboard（幂等）
export async function stopHermesDashboardHandler(): Promise<{
  data: { ok: boolean };
}> {
  await stopHermesDashboard();
  return { data: { ok: true } };
}

// info 查询 Hermes Dashboard 运行状态（渲染层 5s 轮询）
export async function getHermesDashboardStatusHandler(): Promise<{
  data: HermesDashboardStatusResult;
}> {
  return { data: getHermesDashboardStatus() };
}
