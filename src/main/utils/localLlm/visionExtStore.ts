/**
 * 视觉外部 MCP / Skill 配置的持久化与 SKILL.md 解析工具。
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { parseSkillFile } from '../../../shared/localLlm/skills';
import type { VisionExtSkillItem } from '../../../shared/localLlm/vision';

// 持久化结构
export interface VisionExtPersisted {
  enabledServerIds: string[];
  enabledSkillIds: string[];
  addedMcpIds: string[];
  customSkills: VisionExtSkillItem[];
}

// 空默认配置
export function emptyVisionExtConfig(): VisionExtPersisted {
  return { enabledServerIds: [], enabledSkillIds: [], addedMcpIds: [], customSkills: [] };
}

// 读取持久化配置（文件不存在或损坏时回落默认值）
export async function loadVisionExtConfig(dir: string): Promise<VisionExtPersisted> {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(dir, 'vision-external.json'), 'utf8')) as Partial<VisionExtPersisted>;
    const arr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    return {
      enabledServerIds: arr(raw.enabledServerIds),
      enabledSkillIds: arr(raw.enabledSkillIds),
      addedMcpIds: arr(raw.addedMcpIds),
      customSkills: Array.isArray(raw.customSkills)
        ? raw.customSkills.filter((s): s is VisionExtSkillItem => Boolean(s && typeof s.id === 'string' && typeof s.content === 'string'))
        : [],
    };
  } catch {
    return emptyVisionExtConfig();
  }
}

// 原子写入配置（先写临时文件再改名）
export async function saveVisionExtConfig(dir: string, cfg: VisionExtPersisted): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  const target = path.join(dir, 'vision-external.json');
  const tmp = `${target}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(cfg, null, 2), 'utf8');
  await fs.rename(tmp, target);
}

// 解析 SKILL.md 文本为技能正文（兼容无标准 front matter 的自定义文件）
export function parseSkillMarkdown(raw: string, fallbackName: string): { name: string; content: string } {
  const parsed = parseSkillFile(raw);
  if ('skill' in parsed) {
    return { name: fallbackName || parsed.skill.name, content: parsed.skill.body.trim() || parsed.skill.description };
  }
  // 若 front matter 分隔线存在但字段名不规范，剥离头部后取正文
  const t = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (t.startsWith('---\n')) {
    const end = t.indexOf('\n---', 4);
    if (end > 0) {
      const body = t.slice(end + 4).trim();
      if (body) return { name: fallbackName, content: body };
    }
  }
  return { name: fallbackName, content: raw.trim() };
}
