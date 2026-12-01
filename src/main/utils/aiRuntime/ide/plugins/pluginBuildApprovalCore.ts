/**
 * pluginBuildApprovalCore — 插件安装的构建放行门控（纯核心，无 IO）。
 *
 * 背景：部分插件带原生构建/脚本（postinstall 类），安装即执行等于把任意代码
 * 放进宿主进程。本模块把「是否允许构建」变成显式状态机，安装流程据此决定
 * 是继续、挂起等用户确认，还是直接跳过构建。
 *
 * 口径（承接设计 M3）：
 *   - `allow`：用户显式放行，允许执行构建脚本
 *   - `deny`：用户拒绝，安装继续但不执行构建（插件可能功能受限）
 *   - `ask`：需用户确认，安装挂起在 `awaiting-build-approval` 阶段
 *   - 无构建声明的插件恒为 `not-needed`，不进入确认流程
 */

/** 构建放行决策 */
export type PluginBuildApprovalDecision = 'allow' | 'deny' | 'ask' | 'not-needed';

/** 会执行代码的 npm 生命周期脚本（安装/准备阶段自动运行的那一类） */
export const PLUGIN_BUILD_SCRIPT_NAMES = ['preinstall', 'install', 'postinstall', 'prepare'] as const;

/** 单个待执行脚本 */
export interface PluginBuildScript {
  /** 脚本名（preinstall / install / postinstall / prepare） */
  name: string;
  /** 脚本命令原文 */
  command: string;
}

/** 插件的构建需求（从 package.json 检出） */
export interface PluginBuildRequirement {
  /** 是否声明了构建脚本 */
  hasBuildScripts: boolean;
  /** 需要执行的脚本（按生命周期顺序） */
  scripts: PluginBuildScript[];
}

/**
 * 从 package.json 检出构建需求
 *
 * 只认 npm 生命周期脚本：这些脚本在依赖安装阶段会自动执行，
 * 是把任意代码放进宿主进程的主要入口，必须显式放行。
 *
 * @param pkg package.json 解析结果（未知类型按无脚本处理）
 * @returns 构建需求
 */
export function detectPluginBuildRequirement(pkg: unknown): PluginBuildRequirement {
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) {
    return { hasBuildScripts: false, scripts: [] };
  }
  const rawScripts = (pkg as { scripts?: unknown }).scripts;
  if (!rawScripts || typeof rawScripts !== 'object' || Array.isArray(rawScripts)) {
    return { hasBuildScripts: false, scripts: [] };
  }
  const scripts: PluginBuildScript[] = [];
  for (const name of PLUGIN_BUILD_SCRIPT_NAMES) {
    const command = (rawScripts as Record<string, unknown>)[name];
    if (typeof command === 'string' && command.trim()) {
      scripts.push({ name, command: command.trim() });
    }
  }
  return { hasBuildScripts: scripts.length > 0, scripts };
}

/** 单次放行请求 */
export interface PluginBuildApprovalRequest {
  /** 插件展示名 */
  pluginName: string;
  /** 是否声明了构建脚本 */
  hasBuildScripts: boolean;
  /** 用户显式决策（缺省表示未表态） */
  decision?: Exclude<PluginBuildApprovalDecision, 'ask' | 'not-needed'> | null;
  /** 是否已记住该插件的放行选择 */
  remembered?: boolean;
}

/** 放行结论 */
export interface PluginBuildApprovalVerdict {
  /** 生效决策 */
  decision: PluginBuildApprovalDecision;
  /** 是否允许执行构建脚本 */
  allowBuild: boolean;
  /** 是否需挂起等用户确认 */
  awaitingApproval: boolean;
  /** 是否应写入「记住选择」 */
  persistChoice: boolean;
  /** 说明（展示给用户） */
  detail: string;
}

/**
 * 判定构建放行结论
 *
 * @param request 放行请求
 * @returns 结论
 */
export function resolveBuildApproval(request: PluginBuildApprovalRequest): PluginBuildApprovalVerdict {
  if (!request.hasBuildScripts) {
    return {
      decision: 'not-needed',
      allowBuild: false,
      awaitingApproval: false,
      persistChoice: false,
      detail: '该插件没有构建脚本，无需确认。',
    };
  }
  if (request.decision === 'allow') {
    return {
      decision: 'allow',
      allowBuild: true,
      awaitingApproval: false,
      persistChoice: request.remembered !== true,
      detail: '已允许该插件执行构建脚本。',
    };
  }
  if (request.decision === 'deny') {
    return {
      decision: 'deny',
      allowBuild: false,
      awaitingApproval: false,
      persistChoice: request.remembered !== true,
      detail: '已拒绝执行构建脚本，插件将跳过构建安装（可能功能受限）。',
    };
  }
  return {
    decision: 'ask',
    allowBuild: false,
    awaitingApproval: true,
    persistChoice: false,
    detail: `插件「${request.pluginName}」包含构建脚本，需确认后才能继续安装。`,
  };
}

/** origin 元数据（插件来源可追溯） */
export interface PluginOriginMetadata {
  /** 来源类型（marketplace / local / url / git / npm / unknown） */
  sourceKind: string;
  /** 来源标识（市场名、原目录、URL 等；无则 null） */
  sourceRef: string | null;
  /** 安装时间（ISO 字符串） */
  installedAt: string;
  /** 安装时解析到的版本（无则 null） */
  version: string | null;
  /** 源提交号（仅 git 类远程源可解析；无则 null） */
  sourceCommit: string | null;
}

/**
 * 构造 origin 元数据（字段归一，便于落盘与展示）
 *
 * @param input 原始来源信息
 * @returns 归一后的 origin 元数据
 */
export function buildPluginOriginMetadata(input: {
  /** 来源类型 */
  sourceKind: string;
  /** 来源标识 */
  sourceRef?: string | null;
  /** 安装时间 */
  installedAt?: string;
  /** 版本 */
  version?: string | null;
  /** 源提交号 */
  sourceCommit?: string | null;
}): PluginOriginMetadata {
  const sourceKind = typeof input.sourceKind === 'string' ? input.sourceKind.trim() : '';
  const sourceRef = typeof input.sourceRef === 'string' && input.sourceRef.trim() ? input.sourceRef.trim() : null;
  const version = typeof input.version === 'string' && input.version.trim() ? input.version.trim() : null;
  const sourceCommit =
    typeof input.sourceCommit === 'string' && input.sourceCommit.trim() ? input.sourceCommit.trim() : null;
  return {
    sourceKind: sourceKind || 'unknown',
    sourceRef,
    installedAt:
      typeof input.installedAt === 'string' && input.installedAt.trim()
        ? input.installedAt.trim()
        : new Date().toISOString(),
    version,
    sourceCommit,
  };
}
