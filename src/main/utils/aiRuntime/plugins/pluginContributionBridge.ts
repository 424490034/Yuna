/**
 * pluginContributionBridge — 目录插件贡献装配桥（omp 等价层）
 *
 * 职责：
 *   1. 复用既有 pluginContribution.ts 的目录扫描回退机制（显式声明 → 约定目录），
 *      将无 manifest 目录插件的 skills/commands/agents 贡献汇入新链路（7.4 保留清单）；
 *   2. 贡献优先级常量：extension 贡献 90 < 原生目录 100（不遮蔽用户自己的配置）；
 *   3. 插件设置合并 getPluginSettings：全局 lockfile settings ∪ 项目 overrides settings（项目胜）。
 *
 * 扫描容错语义 1:1 保留：单目录失败不拖垮整体，降级为空集合不抛错。
 */
import fs from 'node:fs';
import path from 'node:path';

import {
  buildContributionKey,
  collectAgentItemsFromPaths,
  collectCommandItems,
  collectSkillItemsFromDir,
  mergeSkillsBySlug,
  resolveAgentPaths,
  resolveContributionPaths,
  type PluginCommandItem,
  type PluginSkillItem,
} from '../ide/plugins/pluginContribution';
import { resolveClaudePluginManifestPathSync } from '../ide/plugins/pluginFs';
import { loadProjectOverrides, readPluginRuntimeConfig, writePluginRuntimeConfig } from './pluginRegistry';

// info 复用 pluginRegistry 的项目覆盖读取（.omp/.pi 双目录轮询 + 损坏降级）
export { loadProjectOverrides, readPluginRuntimeConfig, writePluginRuntimeConfig };

/** extension 贡献 provider 优先级（低于原生目录，不遮蔽用户配置） */
export const PLUGIN_CONTRIBUTION_PRIORITY = 90;

/** 原生 capability provider 优先级 */
export const NATIVE_CAPABILITY_PRIORITY = 100;

/** 目录插件贡献视图（承载既有 PluginContributionView 的 skills/commands 最小子集） */
export interface DirectoryPluginContribution {
  /** 贡献键（scope:installDir） */
  pluginId: string;
  /** 插件展示名 */
  pluginName: string;
  /** 安装目录 */
  installDir: string;
  /** 来源域 */
  scope: 'user' | 'project';
  /** 技能贡献（含 agents 贡献合并） */
  skills: PluginSkillItem[];
  /** 命令贡献 */
  commands: PluginCommandItem[];
}

/** 目录扫描入参 */
export interface CollectDirectoryContributionsParams {
  /** 插件根目录（其一级子目录视为候选插件目录） */
  root: string;
  /** 来源域 */
  scope: 'user' | 'project';
}

/** 读取插件目录清单（存在但损坏返回 null-with-broken 标记，缺失返回普通 null） */
interface PluginDirManifestReadResult {
  /** 清单内容（可读时） */
  manifest: { skills?: unknown; commands?: unknown; agents?: unknown } | null;
  /** 清单存在但损坏（调用方应跳过该目录，warn 留痕） */
  broken: boolean;
}

/** 读取插件目录展示名与清单（清单名缺省回退目录名） */
function resolvePluginDirManifest(pluginDir: string): { name: string; state: PluginDirManifestReadResult } {
  const manifestPath = resolveClaudePluginManifestPathSync(pluginDir);
  if (!manifestPath) {
    return { name: path.basename(pluginDir), state: { manifest: null, broken: false } };
  }
  const raw = fs.readFileSync(manifestPath, 'utf8');
  let parsed: { name?: unknown; skills?: unknown; commands?: unknown; agents?: unknown } | null = null;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, '')) as { name?: unknown; skills?: unknown; commands?: unknown; agents?: unknown } | null;
  } catch {
    // info 损坏清单：与蓝本口径一致，由调用方 warn 后跳过该插件目录
    return { name: path.basename(pluginDir), state: { manifest: null, broken: true } };
  }
  const name = parsed && typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : path.basename(pluginDir);
  return { name, state: { manifest: parsed, broken: false } };
}

/**
 * 收集单个目录插件贡献（显式声明 → 约定目录回退，7.4 语义保留）：
 * - 清单存在且声明 skills/commands 字段时按声明路径收集；
 * - 无声明（或无清单）时回退约定目录 skills/、commands/、agents/；
 * - agents 仅按约定目录/声明 .md 收集（合并进技能列表，kind 标记 agent）；
 * - 单插件解析失败降级为 null（调用方跳过），不拖垮兄弟目录。
 */
function collectSingleDirectoryPlugin(pluginDir: string, scope: 'user' | 'project'): DirectoryPluginContribution | null {
  const contributionKey = buildContributionKey(scope, pluginDir);
  const dirManifest = resolvePluginDirManifest(pluginDir);
  // info 清单存在但损坏：warn 后跳过该目录（与蓝本「malformed manifest 由用户修复」一致）
  if (dirManifest.state.broken) {
    console.warn(`[pluginContributionBridge] skipping plugin with malformed manifest: ${pluginDir}`);
    return null;
  }
  const pluginName = dirManifest.name;
  const manifest = dirManifest.state.manifest;

  const contribution: DirectoryPluginContribution = {
    pluginId: contributionKey,
    pluginName,
    installDir: pluginDir,
    scope,
    skills: [],
    commands: [],
  };

  try {
    // info 技能：声明路径优先，缺失回退 skills/ 约定目录
    const skillPaths = manifest ? resolveContributionPaths(manifest.skills, 'skills') : ['skills'];
    const skills = skillPaths.flatMap((declaredPath) =>
      collectSkillItemsFromDir({
        dirPath: path.resolve(pluginDir, declaredPath),
        pluginRoot: pluginDir,
        scope,
        pluginName,
        contributionKey,
      }),
    );

    // info agents：显式声明优先，缺失回退 agents/ 目录 .md 扫描
    const agentPaths = manifest ? resolveAgentPaths(manifest.agents, pluginDir) : resolveAgentPaths(undefined, pluginDir);
    const agents = collectAgentItemsFromPaths({
      declaredPaths: agentPaths,
      pluginRoot: pluginDir,
      scope,
      pluginName,
      contributionKey,
    });

    // info 命令：声明路径优先，缺失回退 commands/ 约定目录
    const commandPaths = manifest ? resolveContributionPaths(manifest.commands, 'commands') : ['commands'];
    const commands = collectCommandItems({
      declaredPaths: commandPaths,
      pluginRoot: pluginDir,
      scope,
      pluginName,
      contributionKey,
    });

    contribution.skills = mergeSkillsBySlug(skills, agents);
    contribution.commands = commands;
  } catch {
    // info 单插件扫描失败降级为空贡献（容错语义保留）
    return contribution;
  }
  return contribution;
}

/**
 * 扫描根目录下全部目录插件贡献：
 * 一级子目录逐个收集；损坏清单/失败扫描降级跳过，不拖垮整体。
 */
export function collectDirectoryPluginContributions(params: CollectDirectoryContributionsParams): DirectoryPluginContribution[] {
  if (!fs.existsSync(params.root) || !fs.statSync(params.root).isDirectory()) {
    return [];
  }
  const out: DirectoryPluginContribution[] = [];
  let entries: fs.Dirent[] = [];
  try {
    entries = fs.readdirSync(params.root, { withFileTypes: true });
  } catch {
    // info 根不可读按空处理
    return [];
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const pluginDir = path.join(params.root, entry.name);
    const contribution = collectSingleDirectoryPlugin(pluginDir, params.scope);
    if (contribution) {
      out.push(contribution);
    }
  }
  return out.sort((a, b) => a.pluginName.localeCompare(b.pluginName));
}

/** getPluginSettings 入参 */
export interface GetPluginSettingsParams {
  /** 插件包名 */
  pluginName: string;
  /** 运行根（lockfile 所在目录） */
  runtimeRoot: string;
  /** 工作区根（读取 .omp/.pi plugin-overrides.json） */
  workspaceRoot?: string | null;
}

/**
 * 插件设置合并（蓝本 loader getPluginSettings 等价）：
 * 全局 lockfile settings ∪ 项目 overrides settings（项目胜）。
 */
export async function getPluginSettings(params: GetPluginSettingsParams): Promise<Record<string, unknown>> {
  const runtimeConfig = await readPluginRuntimeConfig(params.runtimeRoot);
  const projectOverrides = params.workspaceRoot ? await loadProjectOverrides(params.workspaceRoot) : {};
  const global = runtimeConfig.settings[params.pluginName] ?? {};
  const project = projectOverrides.settings?.[params.pluginName] ?? {};
  return { ...global, ...project };
}
