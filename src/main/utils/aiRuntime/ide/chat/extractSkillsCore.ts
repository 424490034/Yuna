/**
 * extractSkillsCore — 会话后技能自提取服务（洋葱圈 Core 层）
 * 参考 Yuna extractSkills：任务完成后用 LLM 分析会话，将可复用工作流蒸馏为
 * `.yuna/skills/<slug>/SKILL.md`（与手动技能同层单层目录；auto_created 标记；上限可配置）
 * 模型调用复用 aiRuntime createLanguageModel + generateText（与 ide chat 同栈）
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { generateText, stepCountIs } from 'ai';
import { aiLogger } from '../../../logger';
import { createLanguageModel } from '../../core/modelFactory';
import type { AIAssistantRuntimeConfig } from '../../core/types';
import {
  mergeSkillUsageStats,
  parseSkillUsageStats,
  type SkillUsageStats,
} from './skillSelfImproveCore';

/** 技能文件存储目录（工作区 .yuna/skills/，自动技能与手动技能同层） */
export const AUTO_SKILLS_DIR = path.join('.yuna', 'skills');

/** 旧版自动技能子目录名（存量 `.yuna/skills/auto/<slug>` 惰性迁移来源） */
export const LEGACY_AUTO_DIR_NAME = 'auto';

/** 触发技能抽取的最少工具调用数 */
const DEFAULT_MIN_TOOL_CALLS_FOR_SKILL = 5;

/** 自动技能上限（超出时按 mtime 淘汰最旧） */
const MAX_AUTO_SKILLS = 50;

/** 单次抽取送入模型的源文本上限 */
const MAX_SOURCE_CHARS = 16_000;

/** 抽取防重入登记（按线程 id）：同线程密集轮不并发重复抽取（对齐 Async inFlight 合并语义） */
const extractionInFlight = new Set<string>();

/** 被防重入丢弃的最后一次请求（key → params；抽取完成后补跑一次，对齐 Async rerunRequested 语义） */
let pendingRerun: { key: string; params: ExtractSkillParams } | null = null;

/** 技能抽取入参形状（extractSkillAfterTurn 参数的内部引用） */
type ExtractSkillParams = {
  workspaceRoot: string;
  threadId: string;
  config: AIAssistantRuntimeConfig;
  conversationText: string;
  toolCallsSinceBaseline: number;
  skillExtraction?: ResolvedSkillExtractionSettings;
  existingSkillSlugs?: string[];
  totalToolCalls?: number;
};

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

/** 技能提炼配置（与原版 AgentSkillExtractionSettings 对齐；无渲染层 UI） */
export type AgentSkillExtractionSettings = {
  enabled?: boolean;
  minToolCallsForSkill?: number;
  maxAutoSkills?: number;
};

/** 提炼配置生效值 */
export type ResolvedSkillExtractionSettings = {
  enabled: boolean;
  minToolCallsForSkill: number;
  maxAutoSkills: number;
};

/** 技能提炼默认配置 */
export const DEFAULT_SKILL_EXTRACTION_SETTINGS: ResolvedSkillExtractionSettings = {
  enabled: true,
  minToolCallsForSkill: DEFAULT_MIN_TOOL_CALLS_FOR_SKILL,
  maxAutoSkills: MAX_AUTO_SKILLS,
};

/**
 * 解析提炼配置生效值（非法/缺失字段回退默认；负数与非有限数值视为非法）
 */
export function resolveSkillExtractionSettings(
  raw: AgentSkillExtractionSettings | unknown | undefined,
): ResolvedSkillExtractionSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_SKILL_EXTRACTION_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const readPositiveInt = (v: unknown, fallback: number): number =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : fallback;
  return {
    enabled: obj.enabled === false ? false : true,
    minToolCallsForSkill: readPositiveInt(
      obj.minToolCallsForSkill,
      DEFAULT_MIN_TOOL_CALLS_FOR_SKILL,
    ),
    maxAutoSkills: readPositiveInt(obj.maxAutoSkills, MAX_AUTO_SKILLS),
  };
}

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

/**
 * 存量 auto 技能目录惰性迁移：把 `<skillsRoot>/auto/<slug>` 搬到 `<skillsRoot>/<slug>`
 * 幂等：目标已存在跳过；auto 清空后删除空壳目录；任何失败静默不阻塞扫描
 */
export async function migrateLegacyAutoSkillDirs(skillsRoot: string): Promise<void> {
  const autoRoot = path.join(skillsRoot, LEGACY_AUTO_DIR_NAME);
  type DirentEntry = Awaited<ReturnType<typeof fs.readdir>>;
  let entries: DirentEntry;
  try {
    entries = (await fs.readdir(autoRoot, {
      withFileTypes: true,
    })) as unknown as DirentEntry;
  } catch {
    return;
  }
  let remaining = 0;
  for (const ent of entries) {
    if (typeof ent.isDirectory === 'function' && !ent.isDirectory()) {
      continue;
    }
    const entName = String(ent.name);
    const srcDir = path.join(autoRoot, entName);
    const destDir = path.join(skillsRoot, entName);
    try {
      await fs.access(destDir);
      remaining += 1;
      continue;
    } catch {
      /* 目标不存在，执行搬移 */
    }
    try {
      await fs.rename(srcDir, destDir);
    } catch {
      remaining += 1;
    }
  }
  // info 有残留（冲突或搬移失败）时保留 auto 目录，避免丢数据
  if (remaining > 0) {
    return;
  }
  try {
    const rest = await fs.readdir(autoRoot);
    if (rest.length === 0) {
      await fs.rmdir(autoRoot);
    }
  } catch {
    /* 清理空壳失败忽略 */
  }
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

/** 自动技能数量上限控制（按目录 mtime 淘汰最旧；上限由配置传入） */
async function enforceMaxAutoSkills(
  workspaceRoot: string,
  maxAutoSkills: number,
): Promise<void> {
  const existing = await listExistingAutoSkills(workspaceRoot);
  if (existing.length < maxAutoSkills) {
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
  const excess = withMtime.length - maxAutoSkills + 1;
  for (const item of withMtime.slice(0, Math.max(0, excess))) {
    try {
      await fs.rm(item.dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

/** 列举现存 auto_created 技能 slug（抽取 prompt 注入既有清单，辅助模型优先更新近重复技能） */
export async function listExistingAutoSkillSlugs(
  skillsRoot: string,
): Promise<string[]> {
  return listAutoSkillSlugsInRoot(skillsRoot);
}

/** 按工作区列举现存 auto_created 技能 slug（调用方免感知技能目录结构） */
export async function listExistingAutoSkillSlugsForWorkspace(
  workspaceRoot: string,
): Promise<string[]> {
  return listAutoSkillSlugsInRoot(getAutoSkillsRoot(workspaceRoot));
}

/** 实际目录扫描：返回含 auto_created frontmatter 的技能 slug */
async function listAutoSkillSlugsInRoot(skillsRoot: string): Promise<string[]> {
  let entries: string[] = [];
  try {
    entries = (await fs.readdir(skillsRoot, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
  const slugs: string[] = [];
  for (const slug of entries) {
    try {
      const raw = await fs.readFile(path.join(skillsRoot, slug, 'SKILL.md'), 'utf8');
      if (/auto_created:\s*true/.test(raw.split('---')[1] ?? '')) {
        slugs.push(slug);
      }
    } catch {
      continue;
    }
  }
  return slugs;
}

/** 统计现存 auto_created 技能数（配置消费与测试辅助） */
export async function countExistingAutoSkills(skillsRoot: string): Promise<number> {
  return (await listExistingAutoSkillSlugs(skillsRoot)).length;
}

/**
 * 执行一次技能抽取（fire-and-forget 调用；失败静默记日志）
 * @param workspaceRoot 工作区根（技能落盘目标）
 * @param threadId 线程 id（防重入 key：同线程密集轮合并，跨线程互不抑制）
 * @param config 已解析的模型运行配置（与 ide chat 同栈）
 * @param conversationText 会话文本（用户消息 + 工具调用摘要）
 * @param toolCallsSinceBaseline 自上次抽取以来的工具调用数
 * @param skillExtraction 提炼配置（生效值；缺省走默认阈值与上限）
 */
export async function extractSkillAfterTurn(
  params: ExtractSkillParams,
): Promise<boolean> {
  // info 防重入（对齐 Async queueExtractSkills inFlight 合并语义）：key 为线程 id——
  // info 同线程密集轮不并发重复 LLM 调用与写盘竞态；被丢弃时记录 rerun 请求，完成后自动补跑一次
  if (extractionInFlight.has(params.threadId)) {
    pendingRerun = { key: params.threadId, params };
    return false;
  }
  extractionInFlight.add(params.threadId);
  try {
    // info 提炼配置生效值（未传时走默认：enabled/5/50）
    const settings =
      params.skillExtraction ?? resolveSkillExtractionSettings(undefined);
    const clipped =
      params.conversationText.length > MAX_SOURCE_CHARS
        ? `${params.conversationText.slice(0, MAX_SOURCE_CHARS)}\n...(truncated)`
        : params.conversationText;
    // info 既有技能清单与累计工具调用注入（对齐 Async userPrompt 附加段）
    const existingSection =
      params.existingSkillSlugs && params.existingSkillSlugs.length > 0
        ? `\n\n【Existing auto skills】\n${params.existingSkillSlugs.join('\n')}`
        : '';
    const totalCallsSection =
      typeof params.totalToolCalls === 'number'
        ? `\n\n【Total tool calls in this thread】${params.totalToolCalls}`
        : '';
    const result = await generateText({
      model: createLanguageModel(params.config),
      system: SKILL_EXTRACTION_SYSTEM_PROMPT,
      prompt: `【最近会话（含工具调用标记）】\n${clipped}${existingSection}${totalCallsSection}\n\n请判定是否值得蒸馏为一个可复用技能，按系统提示输出严格 JSON。`,
      // info 判定任务确定性输出（对齐 Async temp 0）+ 输出上限防 JSON 失控（Async 700）
      temperature: 0,
      maxOutputTokens: 700,
      stopWhen: stepCountIs(2),
    });
    const parsed = parseSkillExtractionResponse(result.text);
    if (!parsed.should_create || !parsed.skill) {
      // info 判定不创建：等同成功（基线重置，下轮从新基线累计）
      return true;
    }
    // info 同 slug 已存在则覆盖更新（auto_created 技能可被后续会话迭代）；合并保留既有使用统计
    const skillsRoot = getAutoSkillsRoot(params.workspaceRoot);
    const skillDir = path.join(skillsRoot, parsed.skill.slug);
    await fs.mkdir(skillDir, { recursive: true });
    let existingStats: Partial<SkillUsageStats> | undefined;
    try {
      const existingRaw = await fs.readFile(path.join(skillDir, 'SKILL.md'), 'utf8');
      existingStats = parseSkillUsageStats(existingRaw);
    } catch {
      /* 无既有文件或读失败，统计从零开始 */
    }
    const mergedStats = mergeSkillUsageStats(existingStats, {
      uses_count: 0,
      last_used: null,
      success_rate: 1,
    });
    // info tool_calls 口径对齐 Async：写线程累计调用数（缺失时回退基线增量）
    const rendered = renderSkillFile(
      parsed.skill,
      params.totalToolCalls ?? params.toolCallsSinceBaseline,
    );
    const withStats = rendered
      .replace(/uses_count:\s*\d+/, `uses_count: ${mergedStats.uses_count}`)
      .replace(
        /last_used:\s*.*/,
        `last_used: ${mergedStats.last_used ?? 'null'}`,
      )
      .replace(/success_rate:\s*[\d.]+/, `success_rate: ${mergedStats.success_rate}`);
    await fs.writeFile(path.join(skillDir, 'SKILL.md'), withStats, 'utf8');
    // info 上限淘汰后置（对齐 Async：写盘成功后再 enforce）——先删后写会在写盘失败时
    // info 丢掉已被删除的旧技能且新技能未落盘，造成净损失
    await enforceMaxAutoSkills(params.workspaceRoot, settings.maxAutoSkills);
    aiLogger.info(`[ide-agent] 技能自提取完成: ${parsed.skill.slug}`);
    return true;
  } catch (err) {
    aiLogger.warn(
      `[ide-agent] 技能自提取失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    // info 失败返回 false（调用方不重置基线，下轮重试——对齐 Async 写盘失败保留基线语义）
    return false;
  } finally {
    extractionInFlight.delete(params.threadId);
    // info rerun 补跑（对齐 Async rerunRequested）：被防重入丢弃的最后一次请求在完成后自动补跑
    const rerun = pendingRerun;
    if (rerun && rerun.key === params.threadId) {
      pendingRerun = null;
      void extractSkillAfterTurn(rerun.params).catch(() => {
        /* 补跑异常已在内部兜底 */
      });
    }
  }
}
