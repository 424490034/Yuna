// info Skills 内置 MCP Server
// info AI Agent 可在对话中自主搜索、安装、创建、卸载技能
// info 单工具 + action 参数设计

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { deadline } from '@deepseek-ai/dsh-timeout';
import { z } from 'zod';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { aiLogger } from '../../../../logger';
import { SkillService } from '../../../skills/SkillService';
import { SKILLS_STORAGE_DIR } from '../../../skills/SkillInstaller';

// info 带超时的 fetch
async function fetchJson(url: string, timeoutMs = 15_000): Promise<unknown> {
  const requestDeadline = deadline(undefined, timeoutMs, 'SKILL_MARKET_TIMEOUT');
  try {
    const res = await fetch(url, { signal: requestDeadline.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    requestDeadline[Symbol.dispose]();
  }
}

// info 市场搜索结果项
interface MarketSkill {
  slug: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  source: 'clawhub' | 'claude-plugins' | 'skills.sh';
  installIdentifier: string;
}

// info 归一 claude-plugins.dev 结果
function normalizeClaudePlugins(raw: unknown): MarketSkill[] {
  const arr = (raw as { skills?: unknown[] })?.skills;
  if (!Array.isArray(arr)) return [];
  return arr.map((item) => {
    const s = item as { id?: string; name?: string; description?: string; version?: string; author?: string; repo?: { owner?: string; name?: string } };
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
    const s = item as { id?: string; name?: string; repo?: { owner?: string; name?: string }; skill?: string };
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

// info 双源并发搜索市场
async function searchSkillMarket(query: string): Promise<MarketSkill[]> {
  const [claudePluginsRes, skillsShRes] = await Promise.allSettled([
    fetchJson(`https://claude-plugins.dev/api/skills?q=${encodeURIComponent(query)}&limit=20`).then(normalizeClaudePlugins),
    fetchJson(`https://skills.sh/api/search?q=${encodeURIComponent(query)}&limit=20`).then(normalizeSkillsSh),
  ]);

  const claudePlugins = claudePluginsRes.status === 'fulfilled' ? claudePluginsRes.value : [];
  const skillsSh = skillsShRes.status === 'fulfilled' ? skillsShRes.value : [];

  if (claudePluginsRes.status === 'rejected') {
    aiLogger.warn(`[SkillsServer] claude-plugins 拉取失败: ${String(claudePluginsRes.reason)}`);
  }
  if (skillsShRes.status === 'rejected') {
    aiLogger.warn(`[SkillsServer] skills.sh 拉取失败: ${String(skillsShRes.reason)}`);
  }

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

// info 创建 Skills MCP Server
// info agentId 为可选参数,传入时安装/注册后自动为该 Agent 启用技能(采用源级 per-agent 启用语义)
export async function createSkillsServer(agentId?: string): Promise<McpServer> {
  const server = new McpServer(
    { name: 'skills', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // info 为当前 Agent 启用指定技能
  // info agentId 缺省时跳过(保持向后兼容,仅完成全局安装)
  async function enableSkillForAgent(
    skillId: string,
  ): Promise<{ enabled: boolean; reason?: string }> {
    if (!agentId || !agentId.trim()) {
      return { enabled: false, reason: '未提供 agentId,跳过 per-agent 启用' };
    }
    try {
      const updated = await SkillService.toggle({
        skillId,
        agentId,
        enabled: true,
      });
      return { enabled: updated?.isEnabled ?? false };
    } catch (err) {
      aiLogger.warn(
        `[SkillsServer] 自动启用失败: skillId=${skillId}, agentId=${agentId}, error=${err instanceof Error ? err.message : String(err)}`,
      );
      return { enabled: false, reason: '启用异常' };
    }
  }

  server.registerTool(
    'skills',
    {
      description:
        '管理 AI 技能(Skills): 搜索市场、查看已安装、安装、卸载、创建目录、注册。' +
        '安装前建议先 search 搜索,确认用户需求后再 install。' +
        '卸载和创建前建议先用 list 查看已安装技能。',
      inputSchema: {
        action: z
          .enum(['search', 'install', 'remove', 'list', 'init', 'register'])
          .describe('操作类型: search=搜索市场, install=安装, remove=卸载, list=列出已安装, init=创建技能目录, register=注册已创建的技能'),
        query: z
          .string()
          .optional()
          .describe('搜索关键词(action=search 时必填)'),
        source: z
          .enum(['clawhub', 'claude-plugins', 'skills.sh'])
          .optional()
          .describe('安装来源(action=install 时必填)'),
        identifier: z
          .string()
          .optional()
          .describe('安装标识(action=install 时必填): clawhub=slug, claude-plugins/skills.sh=owner/repo[/path]'),
        skillId: z
          .string()
          .optional()
          .describe('技能ID(action=remove/list 时可选, 用于筛选)'),
        name: z
          .string()
          .optional()
          .describe('技能文件夹名(action=init/register 时必填)'),
        approveScripts: z
          .boolean()
          .optional()
          .describe('action=install/register 时生效：仅在用户已明确同意安装含脚本/命令/安装钩子的技能后传 true'),
      },
    },
    async (args) => {
      try {
        switch (args.action) {
          // info 搜索市场
          case 'search': {
            if (!args.query?.trim()) {
              return { content: [{ type: 'text', text: JSON.stringify({ error: 'search 操作需要提供 query 参数' }) }] };
            }
            const results = await searchSkillMarket(args.query.trim());
            aiLogger.info(`[SkillsServer] 搜索成功: query=${args.query}, results=${results.length}`);
            return { content: [{ type: 'text', text: JSON.stringify({ success: true, results }, null, 2) }] };
          }

          // info 列出已安装
          case 'list': {
            const skills = await SkillService.list();
            const list = skills.map((s) => ({
              id: s.id,
              name: s.name,
              description: s.description,
              source: s.source,
              isEnabled: s.isEnabled,
              folderName: s.folderName,
              path: path.join(SKILLS_STORAGE_DIR, s.folderName),
            }));
            aiLogger.info(`[SkillsServer] 列出已安装: count=${list.length}`);
            return { content: [{ type: 'text', text: JSON.stringify({ success: true, skills: list }, null, 2) }] };
          }

          // info 安装技能
          case 'install': {
            if (!args.source || !args.identifier?.trim()) {
              return { content: [{ type: 'text', text: JSON.stringify({ error: 'install 操作需要提供 source 和 identifier 参数' }) }] };
            }
            const skill = await SkillService.install({
              source: args.source,
              identifier: args.identifier.trim(),
              approveScripts: args.approveScripts === true,
            });
            // info 安装后自动为当前 Agent 启用(采用源级 per-agent 启用语义)
            const enableResult = await enableSkillForAgent(skill.id);
            aiLogger.info(
              `[SkillsServer] 安装成功: ${skill.name} (${skill.id}), agentEnable=${enableResult.enabled}`,
            );
            return { content: [{ type: 'text', text: JSON.stringify({
              success: true,
              skill: { id: skill.id, name: skill.name, description: skill.description, source: skill.source, isEnabled: skill.isEnabled },
              agentEnabled: enableResult.enabled,
              ...(enableResult.reason ? { agentEnableReason: enableResult.reason } : {}),
            }, null, 2) }] };
          }

          // info 卸载技能
          case 'remove': {
            if (!args.skillId?.trim()) {
              return { content: [{ type: 'text', text: JSON.stringify({ error: 'remove 操作需要提供 skillId 参数' }) }] };
            }
            await SkillService.uninstall(args.skillId.trim());
            aiLogger.info(`[SkillsServer] 卸载成功: ${args.skillId}`);
            return { content: [{ type: 'text', text: JSON.stringify({ success: true, uninstalled: args.skillId }) }] };
          }

          // info 创建技能目录
          case 'init': {
            if (!args.name?.trim()) {
              return { content: [{ type: 'text', text: JSON.stringify({ error: 'init 操作需要提供 name 参数' }) }] };
            }
            const folderName = args.name.trim();
            const targetPath = path.join(SKILLS_STORAGE_DIR, folderName);

            // info 检查是否已存在
            const existing = await SkillService.getByFolderName(folderName);
            if (existing) {
              return { content: [{ type: 'text', text: JSON.stringify({ error: `Skill already exists in DB: ${folderName}` }) }] };
            }
            if (fs.existsSync(targetPath)) {
              const entries = fs.readdirSync(targetPath);
              if (entries.length > 0) {
                return { content: [{ type: 'text', text: JSON.stringify({ error: `Directory not empty: ${targetPath}` }) }] };
              }
            }

            // info 创建目录
            fs.mkdirSync(targetPath, { recursive: true });
            aiLogger.info(`[SkillsServer] 技能目录已创建: ${targetPath}`);
            return { content: [{ type: 'text', text: JSON.stringify({ success: true, path: targetPath }) }] };
          }

          // info 注册已创建的技能
          case 'register': {
            if (!args.name?.trim()) {
              return { content: [{ type: 'text', text: JSON.stringify({ error: 'register 操作需要提供 name 参数' }) }] };
            }
            const folderName = args.name.trim();
            const targetPath = path.join(SKILLS_STORAGE_DIR, folderName);

            // info 验证 SKILL.md 存在
            const skillMdPath = path.join(targetPath, 'SKILL.md');
            if (!fs.existsSync(skillMdPath)) {
              return { content: [{ type: 'text', text: JSON.stringify({ error: `SKILL.md not found at: ${targetPath}. Use init 创建目录后,先用文件工具写入 SKILL.md 再 register。` }) }] };
            }

            const skill = await SkillService.install({
              source: 'directory',
              identifier: targetPath,
              folderName,
              approveScripts: args.approveScripts === true,
            });
            // info 注册后自动为当前 Agent 启用(与 install 行为一致)
            const enableResult = await enableSkillForAgent(skill.id);
            aiLogger.info(
              `[SkillsServer] 技能注册成功: ${skill.name} (${skill.id}), agentEnable=${enableResult.enabled}`,
            );
            return { content: [{ type: 'text', text: JSON.stringify({
              success: true,
              skill: { id: skill.id, name: skill.name, description: skill.description, source: skill.source, isEnabled: skill.isEnabled },
              agentEnabled: enableResult.enabled,
              ...(enableResult.reason ? { agentEnableReason: enableResult.reason } : {}),
            }, null, 2) }] };
          }

          default:
            return { content: [{ type: 'text', text: JSON.stringify({ error: `未知操作: ${args.action}` }) }] };
        }
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        aiLogger.error(`[SkillsServer] 操作失败: action=${args.action}, error=${errorMsg}`);
        return { content: [{ type: 'text', text: JSON.stringify({ success: false, error: errorMsg }) }] };
      }
    },
  );

  return server;
}