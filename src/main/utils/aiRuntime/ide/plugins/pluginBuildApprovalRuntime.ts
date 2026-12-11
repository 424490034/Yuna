/**
 * pluginBuildApprovalRuntime — 安装期构建门控的编排（有 IO）。
 *
 * 流程：读插件 package.json → 检出生命周期脚本 → 查「记住的选择」→
 * 需要时向用户询问 → 允许才执行脚本 → 按用户意愿记住选择。
 *
 * 安全默认：未提供询问通道（例如非任务化安装）时，含构建脚本的插件按「拒绝」处理，
 * 绝不静默执行插件代码。
 */
import path from 'node:path';

import { readJsonFile } from './pluginFs';
import {
  detectPluginBuildRequirement,
  resolveBuildApproval,
  type PluginBuildScript,
} from './pluginBuildApprovalCore';
import {
  readPluginBuildDecision,
  rememberPluginBuildDecision,
} from './pluginBuildApprovalStore';
import { runPluginBuildScripts } from './pluginBuildRunner';

/** 询问通道（由安装任务层提供，内部等待用户确认） */
export type PluginBuildApprovalAsker = (ask: {
  pluginName: string;
  scripts: PluginBuildScript[];
}) => Promise<{ decision: 'allow' | 'deny'; remember: boolean }>;

/** 门控入参 */
export interface PluginBuildGateParams {
  /** 待安装副本目录（脚本工作目录，不得是源市场缓存目录） */
  pluginDir: string;
  /** 插件展示名 */
  pluginName: string;
  /** 市场名（本地直装为 null） */
  marketplaceName: string | null;
  /** 询问通道（缺失时按拒绝处理） */
  askBuildApproval?: PluginBuildApprovalAsker;
  /**
   * 来源是否为 npm registry 包（官方 dsh 语义：registry 包零构建）。
   * npm tarball 的发布物应已含 dist，npm 本就不安装 devDependencies——
   * `prepare`（tsdown/husky 等源码构建）在 tarball 上必然失败，官方 pnpm
   * 安装流程对此类包根本不执行该脚本；仅 git/path 源码安装才需要构建放行。
   * 此标记为 true 时跳过 `prepare`（保留 preinstall/install/postinstall 审批——
   * 原生模块下载脚本在 registry 包上仍合法）。
   */
  fromRegistryTarball?: boolean;
}

/** 门控结论 */
export interface PluginBuildGateResult {
  /** 是否检出构建脚本 */
  hasBuildScripts: boolean;
  /** 生效决策 */
  decision: 'allow' | 'deny' | 'not-needed';
  /** 实际执行的脚本名（按顺序） */
  executedScripts: string[];
}

/**
 * 执行安装期构建门控
 *
 * @param params 门控入参
 * @returns 门控结论
 * @throws 脚本执行失败时抛出 `plugin-build-failed:<脚本名>`
 */
export async function runPluginBuildGate(params: PluginBuildGateParams): Promise<PluginBuildGateResult> {
  const pkg = readJsonFile<unknown>(path.join(params.pluginDir, 'package.json'));
  const requirement = detectPluginBuildRequirement(pkg);
  // info 官方 registry 包零构建语义：npm tarball 不跑 prepare（devDeps 缺失必炸）；
  //      preinstall/install/postinstall 保留——原生模块下载脚本在 registry 包上仍合法
  const scripts =
    params.fromRegistryTarball === true
      ? requirement.scripts.filter((script) => script.name !== 'prepare')
      : requirement.scripts;
  if (scripts.length === 0) {
    return { hasBuildScripts: requirement.hasBuildScripts, decision: 'not-needed', executedScripts: [] };
  }
  const remembered = readPluginBuildDecision(params.marketplaceName, params.pluginName);
  const verdict = resolveBuildApproval({
    pluginName: params.pluginName,
    hasBuildScripts: true,
    decision: remembered?.decision ?? null,
    remembered: remembered !== null,
  });

  let decision: 'allow' | 'deny' = verdict.allowBuild ? 'allow' : 'deny';
  if (verdict.awaitingApproval) {
    // info 无询问通道时按拒绝：含构建脚本的插件不得在无人确认下执行代码
    const answer = params.askBuildApproval
      ? await params.askBuildApproval({ pluginName: params.pluginName, scripts })
      : { decision: 'deny' as const, remember: false };
    decision = answer.decision;
    if (answer.remember) {
      rememberPluginBuildDecision(params.marketplaceName, params.pluginName, answer.decision);
    }
  }

  if (decision === 'deny') {
    return { hasBuildScripts: true, decision: 'deny', executedScripts: [] };
  }
  const result = await runPluginBuildScripts({
    pluginDir: params.pluginDir,
    scripts,
  });
  if (!result.ok) {
    throw new Error(`plugin-build-failed:${result.failedScript ?? 'unknown'}`);
  }
  return {
    hasBuildScripts: true,
    decision: 'allow',
    executedScripts: scripts.map((script) => script.name),
  };
}
