/**
 * extractSkillsCore — 会话后技能自提取服务（洋葱圈 Core 层）
 * 参考 Yuna extractSkills：任务完成后用 LLM 分析会话，将可复用工作流蒸馏为
 * `.yuna/skills/auto/<slug>/SKILL.md`（auto_created 标记；上限 50 个自动技能）
 * 模型调用复用 aiRuntime createLanguageModel + generateText（与 ide chat 同栈）
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { generateText, stepCountIs } from 'ai';
import { aiLogger } from '../../../logger';
import { createLanguageModel } from '../../core/modelFactory';
import type { AIAssistantRuntimeConfig } from '../../core/types';

/** 技能文件存储目录（工作区 .yuna/skills/auto/） */
export const AUTO_SKILLS_DIR = path.join('.yuna', 'skills', 'auto');

/** 触发技能抽取的最少工具调用数 */
const DEFAULT_MIN_TOOL_CALLS_FOR_SKILL = 5;

/** 自动技能上限（超出时按 mtime 淘汰最旧） */
const MAX_AUTO_SKILLS = 50;

/** 单次抽取送入模型的源文本上限 */
const MAX_SOURCE_CHARS = 16_000;

/** 技能草稿（LLM JSON 输出归一化后形状） */
export type ExtractedSkillDraft = {
  slug: string;
  name: string;
  description: string;
  triggers: string[];
  steps: string[];
  tools: string[];
  pitfalls: string[];
  verification: string[];
};

/** 技能抽取判定（工具调用计数由调用方维护并传入） */
export function shouldRunSkillExtraction(params: {
  toolCallsSinceBaseline: number;
  minToolCalls?: number;
  enabled?: boolean;
}): boolean {
  if (params.enabled === false) {
    return false;
  }
  return params.toolCallsSinceBaseline >= (params.minToolCalls ?? DEFAULT_MIN_TOOL_CALLS_FOR_SKILL);
}

/** slug 归一化（小写 kebab-case，≤40 字符；非法返回空串） */
export function sanitizeSkillSlug(raw: string): string {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!normalized || normalized.length > 40) {
    return '';
  }
  return normalized;
}

/** 解析字符串数组（宽松过滤） */
export function parseStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim())
    .filter(Boolean);
}

/** LLM 抽取响应解析（严格 JSON 优先，退化到大括号片段提取） */
export function parseSkillExtractionResponse(text: string): {
  should_create: boolean;
  skill?: ExtractedSkillDraft;
} {
  const trimmed = text.trim();
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        parsed = JSON.parse(match[0]);
      } catch {
        parsed = null;
      }
    }
  }
  const base: { should_create: boolean; skill?: ExtractedSkillDraft } = { should_create: false };
  if (!parsed || typeof parsed !== 'object') {
    return base;
  }
  const obj = parsed as { should_create?: unknown; skill?: unknown };
  if (obj.should_create !== true) {
    return base;
  }
  if (obj.skill && typeof obj.skill === 'object') {
    const s = obj.skill as Record<string, unknown>;
    const slug = sanitizeSkillSlug(typeof s.slug === 'string' ? s.slug : '');
    const name = typeof s.name === 'string' ? s.name.trim() : '';
    const description = typeof s.description === 'string' ? s.description.trim() : '';
    if (slug && name && description) {
      base.should_create = true;
      base.skill = {
        slug,
        name,
        description,
        triggers: parseStringArray(s.triggers),
        steps: parseStringArray(s.steps),
        tools: parseStringArray(s.tools),
        pitfalls: parseStringArray(s.pitfalls),
        verification: parseStringArray(s.verification),
      };
    }
  }
  return base;
}

/** 技能抽取系统提示（判定准则：多次工具调用 + 可复用 + 非平凡） */
const SKILL_EXTRACTION_SYSTEM_PROMPT = `You are a background skill extraction subagent.

Your job is to analyze a completed task and decide if it should be distilled into a reusable skill.
A skill is worth creating ONLY when:
- The task involved multiple tool calls and non-trivial reasoning
- The workflow is likely to recur in the future
- There are clear, reusable steps that can be followed

Return strict JSON with this shape:
{"should_create": true, "skill": {"slug": "kebab-case-slug", "name": "Short title (max 40 chars)", "description": "One-line summary", "triggers": ["keyword1"], "steps": ["Step 1..."], "tools": ["ToolName"], "pitfalls": ["Common mistake..."], "verification": ["How to verify..."]}}

If not worth creating, return {"should_create": false}.
Rules:
- Slug: lowercase, kebab-case, max 40 chars, no spaces
- Prefer updating existing skills over creating near-duplicates
- Do not save ephemeral, one-off, or overly specific tasks
- Do not save tasks that are just simple Q&A with no tool usage
- Return at most 1 skill`;

/** 渲染 SKILL.md 文件内容（frontmatter 含 auto_created 与使用统计） */
export function renderSkillFile(draft: ExtractedSkillDraft, toolCalls: number): string {
  const triggers =
    draft.triggers.length > 0
      ? draft.triggers.join(', ')
      : `（用户显式调用 ./${draft.slug}）`;
  const steps = draft.steps.map((s, i) => `${i + 1}. ${s}`).join('\n');
  const tools = draft.tools.map((t) => `- ${t}`).join('\n') || '- （根据任务动态选择）';
  const pitfalls =
    draft.pitfalls.length > 0 ? draft.pitfalls.map((p) => `- ${p}`).join('\n') : '- 暂无已知陷阱';
  const verification =
    draft.verification.length > 0
      ? draft.verification.map((v) => `- ${v}`).join('\n')
      : '- 根据任务结果确认';
  return [
    '---',
    `name: ${draft.name}`,
    `description: ${draft.description}`,
    `slug: ${draft.slug}`,
    'auto_created: true',
    `created_at: ${new Date().toISOString()}`,
    'uses_count: 0',
    'success_rate: 1.0',
    'last_used: null',
    `tool_calls: ${toolCalls}`,
    '---',
    '',
    '## 触发条件',
    triggers,
    '',
    '## 执行步骤',
    steps,
    '',
    '## 需要的工具',
    tools,
    '',
    '## 常见陷阱',
    pitfalls,
    '',
    '## 验证方法',
    verification,
    '',
  ].join('\n');
}

/** 技能存储根目录（工作区 .yuna/skills/auto） */
function getAutoSkillsRoot(workspaceRoot: string): string {
  return path.join(workspaceRoot, AUTO_SKILLS_DIR);
}

/** 列举现存自动技能（读 frontmatter 识别 auto_created；目录缺失返回空） */
async function listExistingAutoSkills(
  workspaceRoot: string,
): Promise<Array<{ slug: string; dir: string }>> {
  const root = getAutoSkillsRoot(workspaceRoot);
  try {
    const entries = await fs.readdir(root, { withFileTypes: true });
    const out: Array<{ slug: string; dir: string }> = [];
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const skillPath = path.join(root, ent.name, 'SKILL.md');
      try {
        const raw = await fs.readFile(skillPath, 'utf8');
        if (/auto_created:\s*true/.test(raw.split('---')[1] ?? '')) {
          out.push({ slug: ent.name, dir: path.join(root, ent.name) });
        }
      } catch {
        /* 无 SKILL.md 或读取失败跳过 */
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** 自动技能数量上限控制（按目录 mtime 淘汰最旧） */
async function enforceMaxAutoSkills(workspaceRoot: string): Promise<void> {
  const existing = await listExistingAutoSkills(workspaceRoot);
  if (existing.length < MAX_AUTO_SKILLS) {
    return;
  }
  const withMtime: Array<{ slug: string; dir: string; mtime: number }> = [];
  for (const item of existing) {
    try {
      const stat = await fs.stat(item.dir);
      withMtime.push({ ...item, mtime: stat.mtimeMs });
    } catch {
      /* ignore */
    }
  }
  withMtime.sort((a, b) => a.mtime - b.mtime);
  const excess = withMtime.length - MAX_AUTO_SKILLS + 1;
  for (const item of withMtime.slice(0, Math.max(0, excess))) {
    try {
      await fs.rm(item.dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

/**
 * 执行一次技能抽取（fire-and-forget 调用；失败静默记日志）
 * @param workspaceRoot 工作区根（技能落盘目标）
 * @param config 已解析的模型运行配置（与 ide chat 同栈）
 * @param conversationText 会话文本（用户消息 + 工具调用摘要）
 * @param toolCallsSinceBaseline 自上次抽取以来的工具调用数
 */
export async function extractSkillAfterTurn(params: {
  workspaceRoot: string;
  config: AIAssistantRuntimeConfig;
  conversationText: string;
  toolCallsSinceBaseline: number;
}): Promise<void> {
  try {
    const clipped =
      params.conversationText.length > MAX_SOURCE_CHARS
        ? `${params.conversationText.slice(0, MAX_SOURCE_CHARS)}\n...(truncated)`
        : params.conversationText;
    const result = await generateText({
      model: createLanguageModel(params.config),
      system: SKILL_EXTRACTION_SYSTEM_PROMPT,
      prompt: `【最近会话（含工具调用标记）】\n${clipped}\n\n请判定是否值得蒸馏为一个可复用技能，按系统提示输出严格 JSON。`,
      stopWhen: stepCountIs(2),
    });
    const parsed = parseSkillExtractionResponse(result.text);
    if (!parsed.should_create || !parsed.skill) {
      return;
    }
    await enforceMaxAutoSkills(params.workspaceRoot);
    // info 同 slug 已存在则覆盖更新（auto_created 技能可被后续会话迭代）
    const skillDir = path.join(getAutoSkillsRoot(params.workspaceRoot), parsed.skill.slug);
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(
      path.join(skillDir, 'SKILL.md'),
      renderSkillFile(parsed.skill, params.toolCallsSinceBaseline),
      'utf8',
    );
    aiLogger.info(`[ide-agent] 技能自提取完成: ${parsed.skill.slug}`);
  } catch (err) {
    aiLogger.warn(
      `[ide-agent] 技能自提取失败: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}
