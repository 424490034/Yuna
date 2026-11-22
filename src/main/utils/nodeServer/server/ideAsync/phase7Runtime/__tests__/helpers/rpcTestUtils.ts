/**
 * 七期运行时 RPC 测试工具 — 统一调度、成功/失败断言与临时目录创建。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { dispatchPhase7Runtime } from '../../core';
import type {
  Phase7RuntimeDomain,
  Phase7RuntimeErrorCode,
  Phase7RuntimeResponse,
} from '../../types';

/** 调用域动作并断言成功，返回数据对象 */
export async function callOk(
  domain: Phase7RuntimeDomain,
  action: string,
  payload?: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  /** 调度响应 */
  const response = await dispatchPhase7Runtime({ domain, action, payload });
  expect(response.ok).toBe(true);
  if (!response.ok) {
    throw new Error(response.error);
  }
  return response.data as Record<string, unknown>;
}

/** 调用域动作并断言指定失败码 */
export async function callFailure(
  domain: Phase7RuntimeDomain,
  action: string,
  payload: Record<string, unknown> | undefined,
  code: Phase7RuntimeErrorCode,
): Promise<void> {
  /** 调度响应 */
  const response = await dispatchPhase7Runtime({ domain, action, payload });
  expect(response).toMatchObject({ ok: false, code });
}

/** 直接调用并返回原始响应，便于并发断言 */
export function callRaw(
  domain: Phase7RuntimeDomain,
  action: string,
  payload?: Record<string, unknown>,
): Promise<Phase7RuntimeResponse> {
  return dispatchPhase7Runtime({ domain, action, payload });
}

/** 创建带前缀的临时目录 */
export function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** 递归删除临时目录 */
export function removeTempDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

/** 轮询等待条件成立，超时抛错 */
export async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs = 5_000,
): Promise<void> {
  /** 开始时间 */
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await predicate()) {
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('等待条件超时');
}
