/**
 * magicEditToolRuntime — magic 编辑工具与本地 edit 链路的接线。
 *
 * 负责把段落路径解析为受控绝对路径、读取真实文件、提交 edit 引擎，
 * 并在 worker 原生 magic 不可用时回退到本地草稿循环。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { applyMagicExactReplace, resolveMagicTargetPath } from './magicFileApplyCore';
import { runMagicEdit } from './magicRunCore';
import { runNativeMagicSections } from './magicNativeRuntime';
import { parseMagicInput, type MagicSection } from './magicSectionsCore';
import type { MagicCompleter, MagicToolResult, MagicWorkerRuntime } from './magicTypes';
import { resolveMagicWorkerCapability } from './magicWorkerCapabilityCore';

/** magic 编辑工具运行时选项 */
export interface MagicEditToolRuntimeOptions {
  /** 工作区根 */
  workspaceRoot: string;
  /** 辅助模型完成器 */
  complete: MagicCompleter;
  /** 辅助模型名称 */
  modelName: string;
  /** 辅助模型上下文窗口 */
  contextWindow?: number;
  /** 外部取消信号 */
  signal?: AbortSignal;
  /** 额外可写根 */
  writableExtraRoots?: string[];
  /** 逐文件审批 */
  approve?: (section: MagicSection, absolutePath: string) => Promise<boolean>;
  /** 语法校验覆盖 */
  parses?: (code: string, path: string) => Promise<boolean>;
  /** worker 原生 magic 探测与执行入口 */
  worker?: MagicWorkerRuntime;
}

/**
 * 执行 magic 载荷：优先 worker 原生 magic，不可用时回退本地草稿循环。
 * @param input 模型载荷
 * @param runtime 运行时选项
 * @returns 与本地 edit 工具兼容的结果
 */
export async function runMagicEditPayload(
  input: string,
  runtime: MagicEditToolRuntimeOptions,
): Promise<MagicToolResult> {
  const pathContext = {
    workspaceRoot: runtime.workspaceRoot,
    ...(runtime.writableExtraRoots !== undefined ? { writableExtraRoots: runtime.writableExtraRoots } : {}),
  };
  const resolvePath = async (target: string): Promise<string> => resolveMagicTargetPath(target, pathContext);
  const runLocal = (
    localInput: string,
    approve: MagicEditToolRuntimeOptions['approve'],
  ): Promise<MagicToolResult> =>
    runMagicEdit({
      input: localInput,
      complete: runtime.complete,
      modelName: runtime.modelName,
      resolvePath,
      io: {
        read: async (absolute) => fs.readFile(absolute, 'utf8'),
        apply: async (absolute, edit, rawSnapshot) =>
          applyMagicExactReplace({
            absolute,
            displayPath: path.relative(runtime.workspaceRoot, absolute).replace(/\\/g, '/'),
            edit,
            rawSnapshot,
            workspaceRoot: runtime.workspaceRoot,
          }),
      },
      ...(runtime.contextWindow !== undefined ? { contextWindow: runtime.contextWindow } : {}),
      ...(runtime.signal !== undefined ? { signal: runtime.signal } : {}),
      ...(approve !== undefined ? { approve } : {}),
      ...(runtime.parses !== undefined ? { parses: runtime.parses } : {}),
    });
  const local = (localInput: string): Promise<MagicToolResult> => runLocal(localInput, runtime.approve);

  const worker = runtime.worker;
  if (worker === undefined) {
    return local(input);
  }
  const capability = resolveMagicWorkerCapability({
    ...(worker.engineVersion !== undefined ? { engineVersion: worker.engineVersion } : {}),
    ...(worker.probeError !== undefined ? { probeError: worker.probeError } : {}),
    nativeRunnerAvailable: worker.runNative !== undefined,
  });
  if (capability.mode === 'local') {
    const result = await local(input);
    return {
      ...result,
      details: {
        ...result.details,
        runtime: {
          mode: 'local',
          reason: capability.reason,
          ...(worker.engineVersion !== undefined ? { engineVersion: worker.engineVersion } : {}),
        },
      },
      content: [...result.content, { type: 'text', text: `[magic] ${capability.reason}` }],
    };
  }
  if (worker.runNative === undefined) {
    const result = await local(input);
    return {
      ...result,
      details: {
        ...result.details,
        runtime: {
          mode: 'local',
          reason: 'IDE worker 未提供原生 magic 执行入口，已回退本地 magic 草稿循环。',
          ...(worker.engineVersion !== undefined ? { engineVersion: worker.engineVersion } : {}),
        },
      },
    };
  }
  return runNativeMagicSections({
    sections: parseMagicInput(input),
    runNative: worker.runNative,
    runLocal: (localInput) => runLocal(localInput, undefined),
    resolvePath,
    ...(runtime.approve !== undefined ? { approve: runtime.approve } : {}),
    ...(runtime.signal !== undefined ? { signal: runtime.signal } : {}),
    ...(worker.engineVersion !== undefined ? { engineVersion: worker.engineVersion } : {}),
  });
}
