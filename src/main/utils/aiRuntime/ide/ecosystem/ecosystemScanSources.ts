/**
 * 生态扫描来源目录：用户级与项目级的原生/兼容目录集合。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { EcosystemScanSource } from './ecosystemScanCore';

/** 祖先目录遍历深度上限（防异常盘符结构无限上溯） */
const ANCESTOR_MAX_DEPTH = 64;

/** 路径规范化比较形态（Windows 大小写不敏感） */
function normalizeForCompare(input: string): string {
  const resolved = path.resolve(input).replace(/\\/g, '/');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * 同步收集项目祖先目录（含工作区根，由近及远；遇 home 或 git 根停止）。
 * @param root 工作区根
 * @param home 用户主目录
 */
function collectAncestorRoots(root: string, home: string): string[] {
  const homeKey = normalizeForCompare(home);
  const out: string[] = [];
  let current = path.resolve(root);
  for (let depth = 0; depth < ANCESTOR_MAX_DEPTH; depth += 1) {
    out.push(current);
    if (normalizeForCompare(current) === homeKey) break;
    if (fs.existsSync(path.join(current, '.git'))) break;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return out;
}

/**
 * 读取 Claude marketplace 注册表来源（同步）：
 * 用户级与项目级 installed_plugins.json 的 installPath 展开为插件技能根。
 * @param root 工作区根
 * @param home 用户主目录
 */
function readClaudeMarketplaceSources(root: string, home: string): EcosystemScanSource[] {
  const out: EcosystemScanSource[] = [];
  const registries: Array<{ file: string; source: 'user' | 'project' }> = [
    { file: path.join(home, '.claude', 'plugins', 'installed_plugins.json'), source: 'user' },
    { file: path.join(root, '.claude', 'plugins', 'installed_plugins.json'), source: 'project' },
  ];
  for (const { file, source } of registries) {
    let raw: string;
    try {
      raw = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }
    if (!parsed || typeof parsed !== 'object') continue;
    const plugins = (parsed as { plugins?: unknown }).plugins;
    if (!plugins || typeof plugins !== 'object' || Array.isArray(plugins)) continue;
    for (const entries of Object.values(plugins as Record<string, unknown>)) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue;
        const installPath = (entry as { installPath?: unknown }).installPath;
        if (typeof installPath !== 'string' || !installPath.trim()) continue;
        const scope = (entry as { scope?: unknown }).scope;
        out.push({
          source: scope === 'project' ? 'project' : source,
          provider: 'claude-plugins',
          skillsRoot: path.join(path.resolve(installPath), 'skills'),
        });
      }
    }
  }
  return out;
}

/**
 * 构造磁盘扫描来源（用户级 + 工作区祖先 + 单根生态目录）。
 *
 * @param workspaceRoot 工作区根（null 时仅用户级）
 * @returns 来源目录集合
 */
export function createEcosystemScanSources(workspaceRoot: string | null): EcosystemScanSource[] {
  const home = os.homedir();
  const sources: EcosystemScanSource[] = [
    {
      source: 'user',
      provider: 'user',
      skillsRoot: path.join(home, '.yuna', 'skills'),
      commandsRoot: path.join(home, '.yuna', 'commands'),
    },
    // info 兼容其他生态：用户级 .claude 技能/命令/代理
    {
      source: 'user',
      provider: 'claude',
      skillsRoot: path.join(home, '.claude', 'skills'),
      commandsRoot: path.join(home, '.claude', 'commands'),
      agentsRoot: path.join(home, '.claude', 'agents'),
    },
    // info 用户级 .cursor 技能（provider 粒度启停与注入同口径）
    {
      source: 'user',
      provider: 'cursor',
      skillsRoot: path.join(home, '.cursor', 'skills'),
    },
    // info 用户级 OpenCode 官方位置与历史位置并存（单数 skill，兼容复数 skills）
    {
      source: 'user',
      provider: 'opencode',
      skillsRoot: path.join(home, '.config', 'opencode', 'skills'),
    },
    {
      source: 'user',
      provider: 'opencode',
      skillsRoot: path.join(home, '.opencode', 'skill'),
    },
    {
      source: 'user',
      provider: 'opencode',
      skillsRoot: path.join(home, '.opencode', 'skills'),
    },
    // info 用户级 codex / agents 目录
    {
      source: 'user',
      provider: 'codex',
      skillsRoot: path.join(home, '.codex', 'skills'),
    },
    {
      source: 'user',
      provider: 'agents',
      skillsRoot: path.join(home, '.agent', 'skills'),
    },
    {
      source: 'user',
      provider: 'agents',
      skillsRoot: path.join(home, '.agents', 'skills'),
    },
  ];
  if (workspaceRoot?.trim()) {
    const root = path.resolve(workspaceRoot);
    const ancestors = collectAncestorRoots(root, home);
    ancestors.forEach((ancestor, index) => {
      const isRoot = index === 0;
      sources.push({
        source: 'project',
        provider: 'workspace',
        skillsRoot: path.join(ancestor, '.yuna', 'skills'),
        ...(isRoot
          ? {
              commandsRoot: path.join(ancestor, '.yuna', 'commands'),
              agentsRoot: path.join(ancestor, '.yuna', 'agents'),
            }
          : {}),
      });
      sources.push({
        source: 'project',
        provider: 'claude',
        skillsRoot: path.join(ancestor, '.claude', 'skills'),
        ...(isRoot
          ? {
              commandsRoot: path.join(ancestor, '.claude', 'commands'),
              agentsRoot: path.join(ancestor, '.claude', 'agents'),
            }
          : {}),
      });
      sources.push({
        source: 'project',
        provider: 'agents',
        skillsRoot: path.join(ancestor, '.agent', 'skills'),
      });
      sources.push({
        source: 'project',
        provider: 'agents',
        skillsRoot: path.join(ancestor, '.agents', 'skills'),
      });
    });
    // info 单根生态目录（不 walk-up）
    sources.push({
      source: 'project',
      provider: 'cursor',
      skillsRoot: path.join(root, '.cursor', 'skills'),
    });
    sources.push({
      source: 'project',
      provider: 'opencode',
      skillsRoot: path.join(root, '.opencode', 'skill'),
    });
    sources.push({
      source: 'project',
      provider: 'opencode',
      skillsRoot: path.join(root, '.opencode', 'skills'),
    });
    sources.push({
      source: 'project',
      provider: 'codex',
      skillsRoot: path.join(root, '.codex', 'skills'),
    });
    sources.push({
      source: 'project',
      provider: 'github',
      skillsRoot: path.join(root, '.github', 'skills'),
    });
    sources.push(...readClaudeMarketplaceSources(root, home));
  }
  return sources;
}
