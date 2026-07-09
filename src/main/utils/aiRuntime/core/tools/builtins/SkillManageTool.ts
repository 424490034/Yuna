// info skill__manage 内置工具 — AI 自主管理技能(搜索/列表/安装/卸载/启停)
// info namespace 'skill', defer 'auto', 适用于所有 Feature
// info 参照 cherry-studio SkillsServer 设计:单工具 + action 参数,减少 token 开销

import { tool as aiTool } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { SkillService } from '../../../skills/SkillService';
import { setSkillLocalEnabled } from '../../../skills/SkillManagerService';
import { aiLogger } from '../../../../logger';

// info skill__manage 输入 schema
const skillManageSchema = z.object({
  action: z
    .enum(['search', 'list', 'install', 'uninstall', 'toggle'])
    .describe(
      '操作类型: search=搜索市场, list=列出已安装, install=安装, uninstall=卸载, toggle=启用/禁用',
    ),
  query: z
    .string()
    .optional()
    .describe('搜索关键词(action=search 时必填)'),
  source: z
    .enum(['clawhub', 'claude-plugins', 'skills.sh'])
    .optional()
    .describe(
      '安装来源(action=install 时必填): clawhub=ClawHub, claude-plugins=claude-plugins.dev, skills.sh=skills.sh',
    ),
  identifier: z
    .string()
    .optional()
    .describe(
      '安装标识(action=install 时必填): clawhub=slug, claude-plugins/skills.sh=owner/repo[/path]',
    ),
  skillId: z
    .string()
    .optional()
    .describe('技能ID(action=uninstall/toggle 时必填, 从 list 结果获取)'),
  enabled: z
    .boolean()
    .optional()
    .describe('启用状态(action=toggle 时必填): true=启用, false=禁用'),
});

// info 市场搜索结果项
interface MarketSkill {
  // info 唯一标识
  slug: string;
  // info 显示名称
  name: string;
  // info 描述
  description: string;
  // info 版本号
  version: string;
  // info 作者
  author?: string;
  // info 来源
  source: 'clawhub' | 'claude-plugins' | 'skills.sh';
  // info 安装标识(clawhub:slug; claude-plugins/skills.sh:owner/repo[/path])
  installIdentifier: string;
}

// info 带超时的 fetch
async function fetchJson(url: string, timeoutMs = 15000): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// info 归一 claude-plugins.dev 结果
function normalizeClaudePlugins(raw: unknown): MarketSkill[] {
  const arr = (raw as { skills?: unknown[] })?.skills;
  if (!Array.isArray(arr)) return [];
  return arr.map((item) => {
    const s = item as {
      id?: string;
      name?: string;
      description?: string;
      version?: string;
      author?: string;
      repo?: { owner?: string; name?: string };
    };
    const owner = s.repo?.owner || '';
    const repo = s.repo?.name || s.id || '';
    return {
      slug: s.id || `${owner}/${repo}`,
      name: s.name || repo,
      description: s.description || '',
      version: s.version || '',
      author: s.author || owner,
      source: 'claude-plugins' as const,
      installIdentifier: `${owner}/${repo}`,
    };
  });
}

// info 归一 skills.sh 结果
function normalizeSkillsSh(raw: unknown): MarketSkill[] {
  const arr = raw as unknown[];
  if (!Array.isArray(arr)) return [];
  return arr.map((item) => {
    const s = item as {
      id?: string;
      name?: string;
      repo?: { owner?: string; name?: string };
      skill?: string;
    };
    const owner = s.repo?.owner || '';
    const repo = s.repo?.name || '';
    const skill = s.skill || '';
    return {
      slug: s.id || `${owner}/${repo}/${skill}`,
      name: s.name || skill || repo,
      description: '',
      version: '',
      author: owner,
      source: 'skills.sh' as const,
      installIdentifier: skill ? `${owner}/${repo}/${skill}` : `${owner}/${repo}`,
    };
  });
}

// info 双源并发搜索市场(claude-plugins.dev + skills.sh)
async function searchSkillMarket(query: string): Promise<MarketSkill[]> {
  const [claudePluginsRes, skillsShRes] = await Promise.allSettled([
    fetchJson(
      `https://claude-plugins.dev/api/skills?q=${encodeURIComponent(query)}&limit=20`,
    ).then(normalizeClaudePlugins),
    fetchJson(
      `https://skills.sh/api/search?q=${encodeURIComponent(query)}&limit=20`,
    ).then(normalizeSkillsSh),
  ]);

  const claudePlugins =
    claudePluginsRes.status === 'fulfilled' ? claudePluginsRes.value : [];
  const skillsSh =
    skillsShRes.status === 'fulfilled' ? skillsShRes.value : [];

  // info 合并 + 按 name 去重(首结果胜出)
  const seen = new Set<string>();
  const merged: MarketSkill[] = [];
  for (const skill of [...claudePlugins, ...skillsSh]) {
    const key = skill.name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(skill);
  }

  return merged;
}

// info 创建 skill__manage 内置工具的 ToolEntry
// info 命名空间 'skill'，defer 'auto'，适用于所有 Feature
export function createSkillManageToolEntry(): ToolEntry {
  return {
    name: 'skill__manage',
    namespace: 'skill',
    description:
      '搜索、安装、卸载和管理 AI 技能(Skills)。' +
      '可通过 search 搜索市场, list 查看已安装, install 安装新技能, uninstall 卸载, toggle 启用/禁用。' +
      '当用户需要扩展 AI 能力时使用此工具。',
    defer: 'auto',
    applies: () => true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description:
        '管理 AI 技能(Skills): 搜索市场、查看已安装、安装、卸载、启用/禁用。' +
        '安装前建议先 search 搜索, 确认用户需求后再 install。' +
        '卸载和切换状态前建议先用 list 查看已安装技能。',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: skillManageSchema as any,
      execute: async (input: z.infer<typeof skillManageSchema>) => {
        try {
          switch (input.action) {
            // info 搜索市场
            case 'search': {
              if (!input.query?.trim()) {
                return JSON.stringify({
                  error: 'search 操作需要提供 query 参数',
                });
              }
              const results = await searchSkillMarket(input.query.trim());
              aiLogger.info(
                `[skill__manage] 搜索成功: query=${input.query}, results=${results.length}`,
              );
              return JSON.stringify({ success: true, results });
            }

            // info 列出已安装
            case 'list': {
              const skills = await SkillService.list();
              aiLogger.info(
                `[skill__manage] 列出已安装: count=${skills.length}`,
              );
              return JSON.stringify({
                success: true,
                skills: skills.map((s) => ({
                  id: s.id,
                  name: s.name,
                  description: s.description,
                  source: s.source,
                  isEnabled: s.isEnabled,
                  folderName: s.folderName,
                })),
              });
            }

            // info 安装技能
            case 'install': {
              if (!input.source || !input.identifier?.trim()) {
                return JSON.stringify({
                  error: 'install 操作需要提供 source 和 identifier 参数',
                });
              }
              const skill = await SkillService.install({
                source: input.source,
                identifier: input.identifier.trim(),
              });
              aiLogger.info(
                `[skill__manage] 安装成功: ${skill.name} (${skill.id})`,
              );
              return JSON.stringify({
                success: true,
                skill: {
                  id: skill.id,
                  name: skill.name,
                  description: skill.description,
                  source: skill.source,
                  isEnabled: skill.isEnabled,
                },
              });
            }

            // info 卸载技能
            case 'uninstall': {
              if (!input.skillId?.trim()) {
                return JSON.stringify({
                  error: 'uninstall 操作需要提供 skillId 参数',
                });
              }
              await SkillService.uninstall(input.skillId.trim());
              aiLogger.info(
                `[skill__manage] 卸载成功: ${input.skillId}`,
              );
              return JSON.stringify({
                success: true,
                uninstalled: input.skillId,
              });
            }

            // info 启用/禁用
            case 'toggle': {
              if (!input.skillId?.trim() || input.enabled === undefined) {
                return JSON.stringify({
                  error: 'toggle 操作需要提供 skillId 和 enabled 参数',
                });
              }
              await setSkillLocalEnabled(
                input.skillId.trim(),
                input.enabled,
              );
              aiLogger.info(
                `[skill__manage] 切换状态: ${input.skillId} -> ${input.enabled}`,
              );
              return JSON.stringify({
                success: true,
                skillId: input.skillId,
                enabled: input.enabled,
              });
            }

            default:
              return JSON.stringify({
                error: `未知操作: ${input.action}`,
              });
          }
        } catch (err) {
          const errorMsg =
            err instanceof Error ? err.message : String(err);
          aiLogger.error(
            `[skill__manage] 操作失败: action=${input.action}, error=${errorMsg}`,
          );
          return JSON.stringify({ success: false, error: errorMsg });
        }
      },
    }),
  };
}
