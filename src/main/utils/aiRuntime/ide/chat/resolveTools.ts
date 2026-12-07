/**
 * resolveTools — `resolve` / `reject` 工具工厂（暂存预览落地 / 丢弃）。
 *
 * 口径：
 * - 有 pending 预览时，resolve 执行 apply、reject 执行 discard（经注入的 resolvePending 转交 worker 队列）；
 * - 无 pending 时由 worker 侧语义处理（apply 报错 / discard 空成功）；
 * - 纯工厂：不读设置、不直接触达单例，便于单测注入。
 */

import { tool as aiTool } from 'ai';
import { z } from 'zod';

/** 决议执行入口（桥接 worker 的 resolvePending） */
export type ResolvePendingFn = (input: {
  sessionKey: string;
  cwd: string;
  action: 'apply' | 'discard';
  reason: string;
}) => Promise<unknown> | unknown;

/** 工厂选项 */
export interface ResolveToolsOptions {
  /** 线程 id（worker sessionKey） */
  threadId?: string;
  /** 工作区根（worker cwd） */
  workspaceRoot?: string;
  /** 决议执行入口 */
  resolvePending: ResolvePendingFn;
}

/** 工具集合 */
export interface ResolveToolSet {
  /** 应用暂存预览工具 */
  resolve: unknown;
  /** 丢弃暂存预览工具 */
  reject: unknown;
}

/**
 * 把 worker 返回值收敛为字符串
 *
 * @param result worker 返回值
 * @returns 展示文本
 */
function stringifyResult(result: unknown): string {
  if (typeof result === 'string') {
    return result;
  }
  if (result === undefined || result === null) {
    return '';
  }
  try {
    return JSON.stringify(result);
  } catch {
    return String(result);
  }
}

/**
 * 单个决议工具执行
 *
 * @param options 工厂选项
 * @param action apply / discard
 * @param reason 一句话原因
 * @returns 展示文本
 */
async function runResolve(
  options: ResolveToolsOptions,
  action: 'apply' | 'discard',
  reason: string,
): Promise<string> {
  try {
    const result = await options.resolvePending({
      sessionKey: options.threadId ?? 'IDE-shared',
      cwd: options.workspaceRoot ?? '',
      action,
      reason,
    });
    const text = stringifyResult(result);
    return text || `ok: ${action === 'apply' ? 'applied' : 'discarded'} pending preview`;
  } catch (error) {
    return `error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/**
 * 构造 `resolve` / `reject` 工具集
 *
 * @param options 工厂选项
 * @returns 工具集
 */
export function buildResolveToolSet(options: ResolveToolsOptions): ResolveToolSet {
  const reasonSchema = z.string().min(1);
  const resolve = aiTool({
    description:
      'Apply the pending staged preview (e.g. a staged ast_edit), giving a one-sentence reason. ' +
      'Use only while a preview is pending; other tools are skipped until it is resolved.',
    inputSchema: z.object({ reason: reasonSchema.describe('One-sentence reason for applying') }),
    execute: async (input: { reason: string }): Promise<string> =>
      runResolve(options, 'apply', input.reason ?? ''),
  });
  const reject = aiTool({
    description:
      'Discard the pending staged preview, giving a one-sentence reason. ' +
      'Use only while a preview is pending; other tools are skipped until it is resolved.',
    inputSchema: z.object({ reason: reasonSchema.describe('One-sentence reason for discarding') }),
    execute: async (input: { reason: string }): Promise<string> =>
      runResolve(options, 'discard', input.reason ?? ''),
  });
  return { resolve, reject };
}
