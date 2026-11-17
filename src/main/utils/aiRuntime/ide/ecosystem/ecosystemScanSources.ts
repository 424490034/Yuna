/**
 * 生态扫描来源目录：用户级与项目级的原生/兼容目录集合。
 */
import os from 'node:os';
import path from 'node:path';
import type { EcosystemScanSource } from './ecosystemScanCore';

/**
 * 构造磁盘扫描来源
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
    // info 用户级 .cursor 技能（provider 粒度启停与注入同源）
    {
      source: 'user',
      provider: 'cursor',
      skillsRoot: path.join(home, '.cursor', 'skills'),
    },
    // info 用户级 .opencode 技能（官方单数 skill，兼容复数 skills）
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
  ];
  if (workspaceRoot?.trim()) {
    const root = path.resolve(workspaceRoot);
    sources.push({
      source: 'project',
      provider: 'workspace',
      skillsRoot: path.join(root, '.yuna', 'skills'),
      commandsRoot: path.join(root, '.yuna', 'commands'),
      agentsRoot: path.join(root, '.yuna', 'agents'),
    });
    // info 兼容其他生态：项目级 .claude 技能/命令/代理
    sources.push({
      source: 'project',
      provider: 'claude',
      skillsRoot: path.join(root, '.claude', 'skills'),
      commandsRoot: path.join(root, '.claude', 'commands'),
      agentsRoot: path.join(root, '.claude', 'agents'),
    });
    // info 项目级 .cursor 技能（provider 粒度启停与注入同源）
    sources.push({
      source: 'project',
      provider: 'cursor',
      skillsRoot: path.join(root, '.cursor', 'skills'),
    });
    // info 项目级 .opencode 技能（官方单数 skill，兼容复数 skills）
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
  }
  return sources;
}
