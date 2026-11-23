/**
 * magicEditToolRuntime — magic 编辑与主进程本地 edit 链路的接线。
 *
 * 负责把段落路径解析为受控绝对路径、读取真实文件、以「陈旧快照检测 + 临时文件重命名」
 * 的原子替换写回，并把结果整理成与本地 edit 工具兼容的形状；审批由外层 edit 门统一承担。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { buildRangeUnifiedDiff } from '../agentSnapshotCore';
import { isPathInsideRoot } from '../workspaceToolsCore';
import { runMagicEdit } from './magicApplyCore';
import { runNativeMagicSections } from './magicNativeRuntime';
import { parseMagicInput, type MagicSection } from './magicSectionsCore';
import { detectMagicLineEnding, normalizeMagicToLF, restoreMagicLineEndings, stripMagicBom } from './magicTextCore';
import { MagicEditError, type MagicApplyOutcome, type MagicCompleter, type MagicReplaceEdit, type MagicToolResult, type MagicWorkerRuntime } from './magicTypes';
import { resolveMagicWorkerCapability } from './magicWorkerCapabilityCore';

/** 非本地 URL 形态（magic 只改真实文件） */
const REMOTE_URL = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//;

/** magic 工具运行选项 */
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
  /** 可写额外根（多根工作区） */
  writableExtraRoots?: string[];
  /** 逐文件审批（absolute 为校验后的受控路径；缺省视为已批准） */
  approve?: (section: MagicSection, absolutePath: string) => Promise<boolean>;
  /** 语法校验覆盖 */
  parses?: (code: string, path: string) => Promise<boolean>;
  /** worker 原生 magic 探测与执行入口（缺省直接走本地完成器） */
  worker?: MagicWorkerRuntime;
}

/**
 * 解析段落路径为受控绝对路径：拒绝远程 URL，拒绝越出工作区与可写额外根。
 * @param target 段落中的路径
 * @param runtime 运行选项
 * @returns 规范化绝对路径
 */
function resolveTargetPath(target: string, runtime: MagicEditToolRuntimeOptions): string {
  const trimmed = target.trim();
  if (trimmed === '') {
    throw new MagicEditError('A `# path` section names an empty file path.');
  }
  if (REMOTE_URL.test(trimmed)) {
    throw new MagicEditError(`${trimmed} is not a local file; magic edit changes real files.`);
  }
  const abs = path.isAbsolute(trimmed)
    ? path.normalize(trimmed)
    : path.resolve(runtime.workspaceRoot, trimmed);
  const inMainRoot = isPathInsideRoot(path.resolve(runtime.workspaceRoot), abs);
  const inExtraRoot = (runtime.writableExtraRoots ?? []).some(
    (root) => root !== '' && isPathInsideRoot(path.resolve(root), abs),
  );
  if (!inMainRoot && !inExtraRoot) {
    throw new MagicEditError(`${trimmed} is outside the workspace; magic edit writes inside it only.`);
  }
  return abs;
}

/** 以临时文件重命名原子写入（先写同目录临时文件，再覆盖目标） */
async function atomicWriteFile(absolute: string, content: string): Promise<void> {
  const directory = path.dirname(absolute);
  const temp = path.join(
    directory,
    `.${path.basename(absolute)}.magic-${process.pid}-${Date.now()}.tmp`,
  );
  try {
    await fs.writeFile(temp, content, 'utf8');
    await fs.rename(temp, absolute);
  } catch (error) {
    await fs.rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** 替换文本按行切分（空串表示零行；末尾换行是分隔符，不额外产生空行） */
function splitEditLines(text: string): string[] {
  if (text === '') {
    return [];
  }
  const lines = text.split('\n');
  if (text.endsWith('\n')) {
    lines.pop();
  }
  return lines;
}

/**
 * 按已知编辑区间生成单文件 unified diff（不 diff 全文，10k 行文件只产出改动邻域 hunk）。
 * @param displayPath 展示路径
 * @param before 编辑前 LF 内容
 * @param startLine 被替换区域起始行（1 基）
 * @param oldLineCount 被替换行数
 * @param newLines 替换后的行
 */
function buildDiff(
  displayPath: string,
  before: string,
  startLine: number,
  oldLineCount: number,
  newLines: readonly string[],
): string {
  return buildRangeUnifiedDiff(displayPath, before, [
    { startLine, oldLineCount, newLines },
  ]);
}

/**
 * 应用一次精确替换：校验快照未被外部修改、old_string 唯一出现，按原行尾/BOM 写回。
 * @param options 应用选项
 * @returns 真实 diff
 */
async function applyExactReplace(options: {
  absolute: string;
  displayPath: string;
  edit: MagicReplaceEdit;
  rawSnapshot: string;
}): Promise<MagicApplyOutcome> {
  const { absolute, displayPath, edit, rawSnapshot } = options;
  const current = await fs.readFile(absolute, 'utf8');
  // 模型作答期间文件被外部修改：拒绝应用，避免覆盖他人改动
  if (rawSnapshot !== '' && current !== rawSnapshot) {
    throw new MagicEditError(
      `${displayPath} changed while the model was answering; the file is unchanged. Read it again and retry.`,
    );
  }
  const { bom, text } = stripMagicBom(current);
  const lineEnding = detectMagicLineEnding(text);
  const content = normalizeMagicToLF(text);
  const first = content.indexOf(edit.old_string);
  if (first < 0) {
    throw new MagicEditError(
      `The anchored lines are no longer in ${displayPath}; the file is unchanged.`,
    );
  }
  if (content.indexOf(edit.old_string, first + 1) >= 0) {
    throw new MagicEditError(
      `The anchored lines are not unique in ${displayPath}; the file is unchanged.`,
    );
  }
  const nextContent =
    content.slice(0, first) + edit.new_string + content.slice(first + edit.old_string.length);
  const next = bom + restoreMagicLineEndings(nextContent, lineEnding);
  if (next === current) {
    throw new MagicEditError(`The operations produce no changes in ${displayPath}.`);
  }
  await atomicWriteFile(absolute, next);
  const startLine = content.slice(0, first).split('\n').length;
  return {
    diff: buildDiff(
      displayPath,
      content,
      startLine,
      splitEditLines(edit.old_string).length,
      splitEditLines(edit.new_string),
    ),
  };
}

/**
 * 执行 magic 载荷：解析路径、读写真实文件、逐文件独立应用并汇总结果。
 * @param input 模型载荷
 * @param runtime 运行选项
 * @returns 与本地 edit 工具兼容的结果
 */
export async function runMagicEditPayload(
  input: string,
  runtime: MagicEditToolRuntimeOptions,
): Promise<MagicToolResult> {
  const resolvePath = async (target: string): Promise<string> => resolveTargetPath(target, runtime);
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
          applyExactReplace({
            absolute,
            displayPath: path.relative(runtime.workspaceRoot, absolute).replace(/\\/g, '/'),
            edit,
            rawSnapshot,
          }),
      },
      ...(runtime.contextWindow !== undefined ? { contextWindow: runtime.contextWindow } : {}),
      ...(runtime.signal !== undefined ? { signal: runtime.signal } : {}),
      ...(approve !== undefined ? { approve } : {}),
      ...(runtime.parses !== undefined ? { parses: runtime.parses } : {}),
    });
  const local = (localInput: string): Promise<MagicToolResult> =>
    runLocal(localInput, runtime.approve);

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
      content: [
        ...result.content,
        { type: 'text', text: `[magic] ${capability.reason}` },
      ],
    };
  }
  if (worker.runNative === undefined) {
    // 能力结论为 native 时必然存在执行入口，此分支仅作类型收口
    const result = await local(input);
    return {
      ...result,
      details: {
        ...result.details,
        runtime: {
          mode: 'local',
          reason: 'IDE worker 未提供原生 magic 执行入口，已回退本地 magic 完成器。',
          ...(worker.engineVersion !== undefined ? { engineVersion: worker.engineVersion } : {}),
        },
      },
    };
  }
  return runNativeMagicSections({
    sections: parseMagicInput(input),
    runNative: worker.runNative,
    // info 原生失败时该文件已通过审批，本地回退不得二次弹卡
    runLocal: (localInput) => runLocal(localInput, undefined),
    resolvePath,
    ...(runtime.approve !== undefined ? { approve: runtime.approve } : {}),
    ...(runtime.signal !== undefined ? { signal: runtime.signal } : {}),
    ...(worker.engineVersion !== undefined ? { engineVersion: worker.engineVersion } : {}),
  });
}
