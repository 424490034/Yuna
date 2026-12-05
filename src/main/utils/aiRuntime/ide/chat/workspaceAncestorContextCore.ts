/**
 * workspaceAncestorContextCore — 祖先与用户级上下文文件收集纯核心（IO 经注入）。
 *
 * 语义：从 cwd 向祖先目录 walk-up 收集固定名上下文文件（AGENTS.md/RULES.md 等），
 * 越过仓库根后向上限定到用户主目录（不含主目录自身副本）；用户级配置文件独立收集；
 * `contextFiles.extra` 额外文件名以 additive 旁挂，永不占用同名 scope 槽位；
 * 额外文件名按设置来源层分流：项目级（project/path）只从项目祖先与仓库根读取，
 * 用户级（user）仍可读用户目录，缺来源时保持旧行为；
 * 结果按「用户级在前、祖先远→近」排序，空文件不占位、点目录段跳过、支持禁用来源过滤。
 */

import {
  dedupeContainedContextFiles,
  dedupeContextFilesByScope,
  type ContextFile,
} from '../../prompt/contextFiles';
import type { SourceMeta } from '../../prompt/ruleTypes';
import type { SettingsValueSource } from '../settings/settingsScopeTypes';
import {
  defaultAncestorPathOps,
  type AncestorPathOps,
} from './workspaceAncestorPathCore';
import {
  collectUserFiles,
  collectWalkedFiles,
  readContextContent,
} from './workspaceAncestorWalkCore';

export { calculateContextDepth, type AncestorPathOps } from './workspaceAncestorPathCore';
export { createFsAncestorReader } from './workspaceAncestorContextFsCore';

/** 额外上下文文件名 → 设置来源层（取自设置 provenance 的真实解析结果；缺省视为未声明） */
export type ExtraContextProvenance = Readonly<Record<string, SettingsValueSource>>;

/** 收集输入（只读） */
export interface AncestorContextInput {
  /** 起始目录（会话工作目录） */
  cwd: string;
  /** 仓库根（提供时作为 walk-up 边界锚点；缺省退回主目录/根目录） */
  repoRoot?: string | null;
  /** 用户主目录（提供时用于主目录嵌套判定与用户级边界） */
  home?: string | null;
  /** 固定上下文文件名（缺省 AGENTS.md / RULES.md） */
  fileNames?: readonly string[];
  /** 用户级上下文目录（如 ~/.yuna） */
  userDirs?: readonly string[];
  /** contextFiles.extra 额外文件名（additive，不占 scope） */
  extraNames?: readonly string[];
  /** 额外文件名的设置来源层（project/path 启用用户目录门禁；user/缺省保持旧行为） */
  extraProvenance?: ExtraContextProvenance;
  /** 附加检出根（工作树主检出，extra 文件追加源） */
  primaryCheckout?: string | null;
  /** 禁用来源 provider 列表 */
  disabledProviders?: readonly string[];
  /** 禁用文件 basename 列表 */
  disabledNames?: readonly string[];
  /** 最大祖先层数（有界遍历；缺省 32） */
  maxDepth?: number;
  /** 文件读取（缺失/不可读返回 null） */
  readFile: (absPath: string) => string | null;
  /** 路径运算覆盖 */
  pathOps?: Partial<AncestorPathOps>;
}

/** 收集结果 */
export interface AncestorContextResult {
  /** 已排序去重的上下文文件 */
  files: ContextFile[];
  /** 读取告警（缺失文件不告警，仅记录异常） */
  warnings: string[];
}

/** 默认固定上下文文件名 */
export const DEFAULT_ANCESTOR_FILE_NAMES: readonly string[] = ['AGENTS.md', 'RULES.md'];

/**
 * 上下文文件统一排序：用户级在前，其余按祖先远近（远→近）排列；
 * 先按 scope 去重（additive 永不竞争），再做段落包含去重（近 cwd 更权威）。
 */
export function orderAncestorContextFiles(files: readonly ContextFile[]): ContextFile[] {
  const scoped = dedupeContextFilesByScope(files);
  const contained = dedupeContainedContextFiles(scoped);
  const user = contained.filter((file) => file.level === 'user');
  const project = contained
    .filter((file) => file.level !== 'user')
    .sort((left, right) => (right.depth ?? 0) - (left.depth ?? 0));
  return [...user, ...project];
}

/**
 * 收集祖先与用户级上下文文件。
 * @param input 收集参数（路径、名称表、读取器、禁用来源）
 * @returns 排序去重后的上下文文件与告警
 */
export function collectAncestorContext(input: AncestorContextInput): AncestorContextResult {
  const ops: AncestorPathOps = { ...defaultAncestorPathOps, ...input.pathOps };
  const warnings: string[] = [];
  const fileNames = input.fileNames ?? DEFAULT_ANCESTOR_FILE_NAMES;
  // info extra 名去空白并排除内置固定名，避免同一文件被固定名与 extra 双读
  const extraNames = (input.extraNames ?? [])
    .map((name) => name.trim())
    .filter((name) => name.length > 0 && !fileNames.includes(name));
  const collected: ContextFile[] = [
    ...collectUserFiles({ input, ops, fileNames: [...fileNames, ...extraNames], warnings }),
    ...collectWalkedFiles({ input, ops, fileNames, additive: false, warnings }),
  ];
  if (extraNames.length > 0) {
    collected.push(...collectWalkedFiles({ input, ops, fileNames: extraNames, additive: true, warnings }));
    // info 附加检出根：工作树主检出的 extra 文件并入（additive，无深度竞争）
    if (input.primaryCheckout) {
      for (const name of extraNames) {
        const absPath = ops.join(input.primaryCheckout, name);
        const content = readContextContent(input.readFile, absPath, warnings);
        if (content !== null) {
          const source: SourceMeta = { provider: 'custom-context', path: absPath, level: 'project' };
          collected.push({ path: absPath, content, level: 'project', additive: true, _source: source });
        }
      }
    }
  }
  return { files: orderAncestorContextFiles(collected), warnings };
}
