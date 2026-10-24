/**
 * 钩子审批状态持久化：写入用户数据目录的 JSON 文件。
 *
 * 口径：
 * - 原子写（临时文件 + rename），避免半写损坏；
 * - 读取失败或文件不存在时降级为空状态。
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import {
  createEmptyApprovalState,
  parseApprovalState,
  type HooksApprovalState,
} from './hooksApprovalCore';

/** 审批文件名 */
export const HOOKS_APPROVAL_FILE = 'ecosystem-hooks-approval.json';

/**
 * 解析审批状态文件路径
 *
 * @param customPath 测试或特殊调用方覆盖路径
 * @returns 审批状态文件绝对路径
 */
export function resolveHooksApprovalPath(customPath?: string): string {
  return customPath ?? path.join(app.getPath('userData'), HOOKS_APPROVAL_FILE);
}

/**
 * 读取审批状态
 *
 * @param filePath 覆盖路径
 * @returns 审批状态（缺失/损坏降级为空）
 */
export async function readHooksApprovalState(filePath?: string): Promise<HooksApprovalState> {
  const target = resolveHooksApprovalPath(filePath);
  try {
    const raw = await fs.readFile(target, 'utf8');
    return parseApprovalState(JSON.parse(raw.replace(/^\uFEFF/, '')) as unknown);
  } catch {
    return createEmptyApprovalState();
  }
}

/**
 * 写入审批状态（原子替换）
 *
 * @param state 审批状态
 * @param filePath 覆盖路径
 */
export async function writeHooksApprovalState(
  state: HooksApprovalState,
  filePath?: string,
): Promise<void> {
  const target = resolveHooksApprovalPath(filePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  await fs.writeFile(temp, JSON.stringify(state, null, 2), 'utf8');
  await fs.rename(temp, target);
}
