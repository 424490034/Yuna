/**
 * 七期联调公共支撑：类型、断言、RPC 调用与下载轮询。
 */

import { dispatchPhase7RuntimeWithGate } from '../../src/main/utils/nodeServer/server/ideAsync/phase7Runtime/gatedDispatch';
import type {
  Phase7RuntimeDomain,
  Phase7RuntimeResponse,
} from '../../src/main/utils/nodeServer/server/ideAsync/phase7Runtime/types';
import type { Phase7CapabilitySettings } from '../../src/shared/ide/capabilityPhase7Settings';

/** 单条联调结果 */
export interface IntegrationCaseResult {
  /** 用例名称 */
  name: string;
  /** 是否通过 */
  ok: boolean;
  /** 耗时毫秒 */
  durationMs: number;
  /** 说明 */
  detail: string;
}

/** 联调上下文 */
export interface IntegrationContext {
  /** 能力设置 */
  settings: Phase7CapabilitySettings;
  /** 工作区根目录 */
  workspace: string;
  /** 仓库目录 */
  repo: string;
  /** 允许根目录 */
  allowedRoots: string[];
  /** 下载夹具 URL */
  fixtureUrl: string;
  /** 下载夹具根地址 */
  fixtureBaseUrl: string;
}

/** 断言条件 */
export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

/** 读取成功响应数据 */
export function dataOf(response: Phase7RuntimeResponse): Record<string, unknown> {
  assert(response.ok, response.ok ? '' : `${response.code}: ${response.error}`);
  assert(
    typeof response.data === 'object' && response.data !== null,
    'response data is not an object',
  );
  return response.data as Record<string, unknown>;
}

/** 调用统一 RPC 分发层 */
export async function rpc(
  context: IntegrationContext,
  domain: Phase7RuntimeDomain,
  action: string,
  payload: Record<string, unknown> = {},
): Promise<Phase7RuntimeResponse> {
  return dispatchPhase7RuntimeWithGate(
    { domain, action, payload },
    { settings: context.settings },
  );
}

/** 轮询下载任务直到结束 */
export async function waitDownload(
  context: IntegrationContext,
  rootDir: string,
  taskId: string,
): Promise<Record<string, unknown>> {
  for (let index = 0; index < 50; index += 1) {
    const response = await rpc(context, 'downloads', 'status', { rootDir, taskId });
    const data = dataOf(response);
    const task = data.task as Record<string, unknown> | undefined;
    if (task && task.status !== 'running' && task.status !== 'queued') {
      return task;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('download did not finish in time');
}

/** 执行一条联调用例 */
export async function runCase(
  name: string,
  fn: () => Promise<string>,
): Promise<IntegrationCaseResult> {
  const startedAt = Date.now();
  try {
    const detail = await fn();
    return { name, ok: true, durationMs: Date.now() - startedAt, detail };
  } catch (error) {
    return {
      name,
      ok: false,
      durationMs: Date.now() - startedAt,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}
