/**
 * speculativeReadToolBinding — read 类工具的推测执行绑定
 *
 * 资格评估：仅当参数只含单一路径字段（read_file: relPath / read: path）且路径位于只读白名单、
 * 非二进制扩展时适格；带分页/大纲等复杂参数一律不适格。
 * 暂存执行：在推测读作用域内直呼真实工具执行器（结果与原执行逐字节一致），seen 登记被推迟到提交。
 * 认领包装：execute 入口先向活跃协调器认领（指纹一致才复用），不存在/不匹配/失败时回退原执行。
 */

import path from 'node:path';
import { isBinaryFileExtension, isPathAllowedRead } from './workspaceToolsCore';
import { runInSpeculativeReadScope } from './speculativeReadScope';
import type {
  SpeculativeOperationCoordinator,
  SpeculativeToolPolicy,
  ToolSpeculationAssessment,
} from './speculativeExecutionCore';

/** read 类工具 → 路径参数字段映射（read_file 工作区相对 relPath；read 直传 path） */
const SPECULATIVE_READ_TOOL_PATH_KEYS: Record<string, string> = {
  read_file: 'relPath',
  read: 'path',
};

/** 取工具的路径参数字段名（非 read 类工具返回 undefined） */
export function pathKeyForSpeculativeReadTool(toolName: string): string | undefined {
  return SPECULATIVE_READ_TOOL_PATH_KEYS[toolName];
}

/** 资格评估入参 */
export interface SpeculativeReadAssessInput {
  name: string;
  args: Record<string, unknown>;
  workspaceRoot: string;
  extraReadableRoots?: string[];
}

/**
 * 评估 read 类工具调用的推测资格
 * @param input 工具名/参数/工作区根
 * @returns 适格（含 local_read 副作用）或不适格原因
 */
export function assessSpeculativeReadArgs(
  input: SpeculativeReadAssessInput,
): ToolSpeculationAssessment {
  const pathKey = pathKeyForSpeculativeReadTool(input.name);
  if (!pathKey) {
    return { eligible: false, reason: 'unsupported_tool' };
  }
  // info 仅放行"只含路径字段"的整读调用：分页/大纲/起止行等复杂参数不推测
  const keys = Object.keys(input.args);
  if (keys.length !== 1 || keys[0] !== pathKey) {
    return { eligible: false, reason: 'non_trivial_args' };
  }
  const rawValue = input.args[pathKey];
  if (typeof rawValue !== 'string' || rawValue.trim() === '') {
    return { eligible: false, reason: 'invalid_path' };
  }
  // info URL/选择器形态拒绝（file:// 等非本地寻址不推测）
  if (/[?#]/.test(rawValue) || /^[a-z][a-z0-9+.-]*:\/\//i.test(rawValue)) {
    return { eligible: false, reason: 'non_local_path' };
  }
  const normalized = rawValue.replace(/\\/g, '/');
  const abs = path.isAbsolute(rawValue)
    ? path.resolve(rawValue)
    : path.resolve(input.workspaceRoot, normalized);
  if (!isPathAllowedRead(abs, input.workspaceRoot, input.extraReadableRoots)) {
    return { eligible: false, reason: 'outside_workspace' };
  }
  if (isBinaryFileExtension(normalized)) {
    return { eligible: false, reason: 'binary_extension' };
  }
  return {
    eligible: true,
    effect: { kind: 'local_read', resources: [{ path: abs, access: 'read' }] },
  };
}

/** read 工具绑定（策略 + 认领包装工具对象） */
export interface SpeculativeReadToolBinding {
  name: string;
  pathKey: string;
  policy: SpeculativeToolPolicy;
  claimingTool: unknown;
}

/** 工具绑定构造入参 */
export interface SpeculativeReadToolBindingInput {
  name: string;
  tool: unknown;
  workspaceRoot?: string;
  extraReadableRoots?: string[];
  lookupCoordinator?: () => SpeculativeOperationCoordinator | undefined;
  /** 认领提交回调（补记暂存期跳过的读后登记，如重读环路 tracker） */
  onCommitted?: (args: Record<string, unknown>, result: unknown) => void;
}

/**
 * 为 read 类工具创建推测绑定（非 read 类/无执行器/无工作区返回 undefined）
 * @param input 工具名/工具对象/工作区根/协调器查找回调
 * @returns 绑定或 undefined
 */
export function createSpeculativeReadToolBinding(
  input: SpeculativeReadToolBindingInput,
): SpeculativeReadToolBinding | undefined {
  const { name, tool, workspaceRoot, extraReadableRoots, lookupCoordinator, onCommitted } = input;
  const pathKey = pathKeyForSpeculativeReadTool(name);
  if (!pathKey || !workspaceRoot || !tool || typeof tool !== 'object') {
    return undefined;
  }
  const executable = tool as {
    execute?: (input: unknown, options?: unknown) => Promise<unknown>;
  };
  if (typeof executable.execute !== 'function') {
    return undefined;
  }
  const innerExecute = (value: unknown): Promise<unknown> =>
    executable.execute!(value);
  // info 暂存执行：真实执行器重放（作用域内跳过 seen/环路登记），结果即交付文本
  const policy: SpeculativeToolPolicy = {
    assess: (args) =>
      assessSpeculativeReadArgs({ name, args, workspaceRoot, extraReadableRoots }),
    execute: async (context, signal) => {
      if (signal.aborted) {
        throw new Error('推测执行已中止');
      }
      const result = await runInSpeculativeReadScope(() => innerExecute(context.args));
      return { result };
    },
    commit: (context, outcome) => {
      // info 认领提交：补记暂存期跳过的读后登记（提交失败路径不回调，保持未记）
      onCommitted?.(context.args, outcome.result);
      return undefined;
    },
  };
  // info 认领包装：分发入口先复用已算好的结果，未命中回退原执行
  const claimingTool: Record<string, unknown> = {
    ...(tool as Record<string, unknown>),
    execute: async (value: unknown, options?: { toolCallId?: string }) => {
      const coordinator = lookupCoordinator?.();
      if (coordinator && options?.toolCallId) {
        const claimed = await coordinator.claim(
          options.toolCallId,
          name,
          (value && typeof value === 'object' ? value : {}) as Record<string, unknown>,
        );
        if (claimed) {
          return claimed.result;
        }
      }
      return innerExecute(value);
    },
  };
  return { name, pathKey, policy, claimingTool };
}
