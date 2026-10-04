// info DeepSeek Harness（DSH）托管服务 handler（start/stop/get_status/inventory）
// info 渲染层经 nodeServer 调用，启动成功返回 url，由渲染层以系统浏览器打开

import type {
  DeepSeekHarnessStartInput,
  DeepSeekHarnessStatusResult,
} from '../../../../../../shared/types/codeCli';
import {
  getDeepSeekHarnessStatus,
  startDeepSeekHarness,
  stopDeepSeekHarness,
} from '../../../../aiRuntime/codeCli/deepSeekHarness/service';
import { collectDshRuntimeInventory } from '../../../../aiRuntime/codeCli/deepSeekHarness/dshRuntimeInventory';

// info 启动 DSH Web 服务（gateway/direct 双模式，成功返回可用 URL）
export async function startDeepSeekHarnessHandler({
  requestBody,
}: {
  requestBody: { body: DeepSeekHarnessStartInput };
}): Promise<{ data: { success: boolean; url?: string; message?: string } }> {
  const result = await startDeepSeekHarness(requestBody.body);
  if (result.success) return { data: { success: true, url: result.url } };
  return { data: { success: false, message: result.message } };
}

// info 停止 DSH Web 服务（幂等）
export async function stopDeepSeekHarnessHandler(): Promise<{ data: { ok: boolean } }> {
  await stopDeepSeekHarness();
  return { data: { ok: true } };
}

// info 查询 DSH 运行状态（渲染层 5s 轮询）
export async function getDeepSeekHarnessStatusHandler(): Promise<{
  data: DeepSeekHarnessStatusResult;
}> {
  return { data: getDeepSeekHarnessStatus() };
}

// info 盘点 DSH 运行时资产（反向读取 ~/.dsh 已装插件与技能；失败由盘点函数降级为空清单）
export async function getDeepSeekHarnessInventoryHandler(): Promise<{
  data: Awaited<ReturnType<typeof collectDshRuntimeInventory>>;
}> {
  return { data: await collectDshRuntimeInventory() };
}
