/**
 * agentMessagePrepCore — agent 轮次消息预处理纯核心（洋葱圈 Core 层）
 * 轮次消息预处理语义：斜杠命令模板展开（$ARGUMENTS/{{args}}）、
 * 技能 ./slug 前缀触发（正文注入）、规则全文注入（frontmatter 剥离）、
 * 规则文件内 @ 引用内联展开（注入前统一执行，环路/深度/缺失/超限防护）、
 * 设置域规则三 scope（always 恒注入 / glob 路径命中 / manual @rule 调用）
 * 与可读资源根（readableRoots）收集。
 * 纯函数无 IO：磁盘技能/命令/规则清单由 Service 层动态扫描后喂入。
 */

import { makeRe as minimatchMakeRe } from 'minimatch';
import os from 'node:os';
import path from 'path';
import type { SkillProviderId } from '../../../../../shared/ide/skillProviders';
// info token 级整词截断与共享估算，替换规则材料的纯字符折算
import { estimateTextTokens, truncateToTokens } from '../../../../../shared/ai/tokenCore';
import { dedupeAlwaysApplyRules } from '../../prompt/contextFiles';
import {
  expandModelMentions,
  renderModelMentionNotice,
  type ModelMention,
  type ModelMentionCandidate,
} from '../../core/modelMentionCore';
import { parseSkillInvocation, renderSkillPromptMessage } from '../../prompt/skillRender';
import { resolveSkillVisibilityFlags } from '../../prompt/skills';
import { renderMemoryDeveloperBlock } from '../../memory/memoryDeveloperInjectCore';
import { renderContextNotesInjectionBlock } from '../session/contextNotesInjectCore';
import { expandRuleImportsForRules } from './atImportExpandCore';
import { parseCommandArgs, substituteArgs } from './commandArgsCore';
import { closeUnclosedCodeFence } from './codeFenceCore';
import { parseMarkdownFrontmatter } from './markdownFrontmatterCore';
import { collectAtWorkspacePathsInText } from './workspaceContextCore';
import {
  collectAncestorContext,
  createFsAncestorReader,
  type AncestorContextResult,
  type AncestorPathOps,
  type ExtraContextProvenance,
} from './workspaceAncestorContextCore';
import {
  computeWorkspaceFilesSignature,
  createSignatureSnapshotCache,
  deriveNestedContextCandidates,
} from './workspaceContextBundleCore';
import { CHILLAX_MAGIC_KEYWORD } from './magicKeywordThinkingCore';
import {
  dedupeAlwaysApplyRulesWithSources,
  renderSkillsIndexBlockDetailed,
} from './systemPromptGovernanceCore';
import { renderSkillsOverflowBlock, sortSkillsByRelevance } from './skillRelevanceCore';

/** 磁盘技能条目（扫描结果宽松形状） */
import {
  resolveRuleBuckets,
  ruleAppliesToAgent,
  type RuleBucketKind,
} from './contextEntries/ruleBucketsCore';

export type AgentPrepSkill = {
  /** 技能 slug（目录名） */
  slug: string;
  /** SKILL.md 正文（frontmatter 已剥离） */
  content: string;
  /** 技能展示名（frontmatter name/title；缺省用 slug） */
  name?: string;
  /** 技能描述（frontmatter description） */
  description?: string;
  /** 技能目录绝对路径（渲染 Base directory 头与目录宏替换） */
  skillDir?: string;
  /** 隐藏技能：不进模型技能索引，但仍可经 skill:// 寻址（显式调用可达） */
  hide?: boolean;
  /** 触发时全文注入正文（frontmatter inline_body: true；质量契约型技能绕过按需读取） */
  inlineBody?: boolean;
  /** 能力源（用于整源启停过滤；缺省视为始终注入） */
  source?: 'user' | 'workspace' | 'plugin' | 'legacy';
  /** 来源 provider（细粒度来源标识；用于按 provider 启停与同名冲突裁决） */
  provider?: SkillProviderId;
};

/** 磁盘规则条目 */
export type AgentPrepRule = {
  /** 规则文件相对路径 */
  relPath: string;
  /** 正文（frontmatter 剥离） */
  content: string;
  /**
   * frontmatter alwaysApply：仅显式 true 恒注入；
   * false/缺省均按需读取（缺省不再视作恒注入）
   */
  alwaysApply?: boolean;
  /** frontmatter globs（非恒注入时按 @ 引用路径匹配，命中任一模式即注入） */
  globPatterns?: string[];
  /** frontmatter description（规则清单展示用） */
  description?: string;
  /** 能力源（用于整源启停过滤；缺省视为始终注入） */
  source?: 'user' | 'workspace' | 'plugin' | 'legacy';
  /** 规则名（缺省由 relPath 派生；禁用/代理作用域/去重使用） */
  name?: string;
  /** frontmatter enabled：显式 false 时整条规则不注入 */
  enabled?: boolean;
  /** frontmatter condition / astCondition：条件注入规则，不进入静态分桶 */
  condition?: string;
  /** frontmatter agents：代理名 glob 或名单，未匹配时不注入 */
  agents?: string | string[];
};

/** 规则聚合总预算（字节；单文件上限之外的目录级护栏，防多规则文件叠加撑爆前缀） */
export const RULES_TOTAL_BUDGET_BYTES = 64_000;

/** 目录规则指针清单上限（IDE AGENTS_MD_LIMIT 同值） */
export const DIR_CONTEXT_LIMIT = 200;

/** 嵌套上下文候选签名快照（同一清单跨回合复用派生结果，清单签名变化即失效） */
const dirContextSnapshot = createSignatureSnapshotCache<string[]>(8);

/**
 * 从工作区文件清单筛选深层目录规则文件（纯函数）：
 * 深度 ≥1 且文件名为 AGENTS.md/CLAUDE.md/GEMINI.md/RULES.md；忽略目录段整条剔除；
 * 去重排序后截断至上限；根级文件不列入（已由 loadWorkspaceRules 全文加载）。
 * 派生结果按清单签名缓存，消除同一清单每回合重复派生。
 */
export function collectDirContextEntries(workspaceFiles: string[]): string[] {
  const signature = computeWorkspaceFilesSignature(workspaceFiles);
  return dirContextSnapshot.resolve(signature, () =>
    deriveNestedContextCandidates(workspaceFiles, DIR_CONTEXT_LIMIT),
  );
}

/**
 * 目录规则指针块渲染（IDE project-prompt 的 dir-context 同语义）：
 * 逐条相对路径，指示模型编辑该目录前 MUST read_file 读取全文；空列表 null 不注入
 */
export function renderDirContextBlock(entries: string[]): string | null {
  if (entries.length === 0) {
    return null;
  }
  const lines = entries.map((e) => `- ${e}`);
  const tail =
    entries.length >= DIR_CONTEXT_LIMIT ? `\n…（其余条目省略，可用 glob 检索）` : '';
  return `【目录规则指引】以下子目录存在规则文件（AGENTS.md/CLAUDE.md/GEMINI.md），编辑对应目录下文件前 MUST 先用 read_file 读取该文件全文再操作：\n${lines.join('\n')}${tail}`;
}

/**
 * 按分类漏斗挑选条目（token 口径；条目按真实来源类目标注，超类目预算降级）
 *
 * @param args.items 待挑选条目
 * @param args.kind 条目真实来源类目（消费方声明，不再强塞单一桶）
 * @param args.budgetBytes 聚合预算（字节，内部按 4 字符≈1 token 换算为类目级上限）
 * @param args.sourceOf 来源标识（用于稳定排序与观测）
 * @param args.tokensOf token 估算
 * @returns 接受与降级条目及降级文案
 */
function pickByRuleBuckets<T>(args: {
  items: readonly T[];
  kind: RuleBucketKind;
  budgetBytes: number;
  sourceOf: (item: T, index: number) => string;
  tokensOf: (item: T) => number;
}): { accepted: T[]; demoted: T[]; degradations: string[] } {
  if (args.items.length === 0) {
    return { accepted: [], demoted: [], degradations: [] };
  }
  const categoryBudget = Math.max(1, Math.floor(args.budgetBytes / 4));
  const budgets: Partial<Record<RuleBucketKind, number>> = { [args.kind]: categoryBudget };
  const result = resolveRuleBuckets(
    args.items.map((item, index) => ({
      kind: args.kind,
      source: args.sourceOf(item, index),
      tokens: args.tokensOf(item),
      payload: item,
    })),
    { defaultBudgets: budgets, strategy: 'trim-newest' },
  );
  // info 首条恒保留（预算为 0 或单条即超预算时仍注入，避免规则完全失效）
  if (result.accepted.length === 0 && result.demoted.length > 0) {
    const [first, ...rest] = result.demoted;
    return { accepted: [first], demoted: rest, degradations: result.degradations };
  }
  return { accepted: result.accepted, demoted: result.demoted, degradations: result.degradations };
}

/**
 * 规则聚合总量预算（目录级护栏）：按序保留规则，累计正文超预算后条目移入降级列表（demotedRules）。
 * 降级条目由调用方渲染为索引（relPath + description + read_file 提示），不再静默丢弃；
 * 超额降级文案随结果回传（degradations），供装配层汇总观测。
 * 字节口径：与系统提示端到端总断路器（enforceSystemPromptBudget）同单位，
 * 中文等多字节文本按字符计量会低估实际占用，致规则块击穿总预算后拖垮后续段。
 * @param rules 单文件上限已生效的规则列表
 * @param budgetBytes 聚合预算（缺省 64KB）
 * @returns 预算内规则、降级条目列表、降级数量与降级文案
 */
export function enforceRulesTotalBudget(
  rules: AgentPrepRule[],
  budgetBytes = RULES_TOTAL_BUDGET_BYTES,
): { rules: AgentPrepRule[]; droppedCount: number; demotedRules: AgentPrepRule[]; degradations: string[] } {
  const { accepted, demoted, degradations } = pickByRuleBuckets({
    items: rules,
    // info 磁盘规则文件真实来源类目
    kind: 'rule',
    budgetBytes,
    sourceOf: (rule) => rule.relPath,
    tokensOf: (rule) =>
      Math.ceil(
        (Buffer.byteLength(rule.content, 'utf8') + Buffer.byteLength(rule.relPath, 'utf8') + 8) / 4,
      ),
  });
  return { rules: accepted, droppedCount: demoted.length, demotedRules: demoted, degradations };
}

/** 系统提示端到端总预算（字节；各段独立护栏之外的最终断路器，防新增注入块无声绕过） */
export const SYSTEM_PROMPT_BUDGET_BYTES = 96 * 1024;

/**
 * 系统提示端到端总断路器：sections 按序保留，累计字节超预算后丢弃剩余 sections 并插警告行。
 * 任何未来新增的注入块超预算时在此被拦下（留 warn 供排查），不再可能无声膨胀。
 * @param sections 系统提示各段（按优先级排序）
 * @param budgetBytes 总预算（缺省 96KB）
 * @returns 裁剪后的 sections（至少保留首段）
 */
export function enforceSystemPromptBudget(
  sections: string[],
  budgetBytes = SYSTEM_PROMPT_BUDGET_BYTES,
): string[] {
  if (sections.length === 0) {
    return sections;
  }
  const out: string[] = [];
  let used = 0;
  let dropped = 0;
  for (const section of sections) {
    const cost = Buffer.byteLength(section, 'utf8');
    // info 首段恒保留（核心身份指令不可丢），其余段超预算即止
    if (out.length > 0 && used + cost > budgetBytes) {
      dropped += 1;
      continue;
    }
    out.push(section);
    used += cost + 2;
  }
  if (dropped > 0) {
    out.push(
      `…（系统提示超过 ${Math.round(budgetBytes / 1024)}KB 预算，已省略 ${dropped} 个上下文段；需要细节时用 glob/grep/read_file 检索）`,
    );
  }
  return out;
}

/** 斜杠命令条目（与渲染层 AgentCommand 契约一致的宽松形状） */
export type AgentPrepCommand = {
  /** 命令名（不含 /） */
  name: string;
  /** 斜杠触发词（不含 /，如 plan） */
  slash: string;
  /** 命令正文模板 */
  body: string;
  /** template=传统宏展开；prompt=body 作为按需注入说明；缺省 template */
  invocation?: 'template' | 'prompt';
  /** 侧路问答命令（frontmatter side: true；侧问不写入主会话） */
  side?: boolean;
  description?: string;
  /** 命令目录绝对路径（prompt 模式目录宏替换） */
  commandDir?: string;
  /** 是否启用位置参数（$1/$2/$@/$@[n:m]）替换；缺省仅整串宏替换 */
  positionalArgs?: boolean;
  /** 能力源（用于整源启停过滤；缺省视为始终注入） */
  source?: 'user' | 'workspace' | 'plugin' | 'legacy';
};

/** 剥离 markdown frontmatter（--- 包围段） */
export function stripFrontmatter(content: string): string {
  const m = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(content);
  return m ? content.slice(m[0].length) : content;
}

/** 解析单行 frontmatter 值：去引号 + 逗号/单行数组拆分为字符串列表 */
function parseFrontmatterListValue(value: string): string[] {
  const raw = value.trim().replace(/^["']|["']$/g, '').trim();
  if (!raw) {
    return [];
  }
  const inner = /^\[(.*)\]$/.exec(raw)?.[1] ?? raw;
  return inner
    .split(',')
    .map((item) => item.trim().replace(/^["']|["']$/g, ''))
    .filter((item) => item.length > 0);
}

/**
 * 解析规则文件 frontmatter 元数据（globs/alwaysApply/description）：
 * 仅支持 `key: value` 单行宽松解析（YAML 单行数组与逗号串兼容）；
 * 无 frontmatter 时 body 即原文、元数据缺省（纯 md 规则视作恒注入）
 */
export function parseRuleFrontmatter(content: string): {
  body: string;
  alwaysApply?: boolean;
  globPatterns?: string[];
  description?: string;
  enabled?: boolean;
  condition?: string;
  agents?: string[];
} {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(content);
  if (!m) {
    return { body: content };
  }
  let alwaysApply: boolean | undefined;
  let globPatterns: string[] | undefined;
  let description: string | undefined;
  let enabled: boolean | undefined;
  let condition: string | undefined;
  let agents: string[] | undefined;
  for (const line of m[1].split('\n')) {
    const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
    if (!kv) {
      continue;
    }
    const key = kv[1].toLowerCase();
    const value = kv[2].trim();
    if (key === 'alwaysapply') {
      alwaysApply = value === 'true' ? true : value === 'false' ? false : undefined;
    } else if (key === 'globs') {
      globPatterns = parseFrontmatterListValue(value);
    } else if (key === 'description') {
      description = value.replace(/^["']|["']$/g, '').trim() || undefined;
    } else if (key === 'enabled') {
      enabled = value === 'false' ? false : value === 'true' ? true : undefined;
    } else if (key === 'condition' || key === 'astcondition') {
      const parsed = value.replace(/^["']|["']$/g, '').trim();
      condition = parsed || condition;
    } else if (key === 'agents') {
      agents = parseFrontmatterListValue(value);
    }
  }
  return {
    body: content.slice(m[0].length),
    alwaysApply,
    globPatterns: globPatterns && globPatterns.length > 0 ? globPatterns : undefined,
    description,
    enabled,
    condition,
    agents: agents && agents.length > 0 ? agents : undefined,
  };
}

/** 解析 frontmatter 键值（name/title/description/hide/inline_body；块标量统一展开） */
export function parseFrontmatterMeta(content: string): {
  name?: string;
  description?: string;
  hide?: boolean;
  inlineBody?: boolean;
} {
  const { meta } = parseMarkdownFrontmatter(content);
  const name = meta.name ?? meta.title;
  // info hide/inline_body 标记统一走移植版唯一解析源（与技能装载层同一判定）
  const flags = resolveSkillVisibilityFlags(meta);
  return {
    ...(name ? { name } : {}),
    ...(meta.description ? { description: meta.description } : {}),
    ...flags,
  };
}

/** 设置域规则条目（与渲染端 AgentRule 契约一致的宽松形状） */
export type AgentConfiguredRule = {
  /** 规则 id（manual @rule 调用可用 id 命中） */
  id: string;
  /** 规则名（manual @rule 调用可用名称命中） */
  name: string;
  /** 规则正文 */
  content: string;
  /** 作用域：always=每轮恒注入；glob=用户消息 @ 路径命中注入；manual=@rule: 显式调用 */
  scope: 'always' | 'glob' | 'manual';
  /** glob 作用域的匹配模式（相对工作区路径） */
  globPattern?: string;
  /** 是否启用（缺省视为启用） */
  enabled: boolean;
  /** 来源轨（user=全局设置；project=工作区 .yuna/agent.json）；undefined=未标注轨 */
  origin?: 'user' | 'project';
};

/** 技能命中寻址信息（使用统计与会话正文去重的数据源；无命中 null） */
export interface AgentPrepSkillHit {
  /** 技能展示名（name 缺省 slug；与触发指引头一致） */
  name: string;
  /** 技能 slug（目录名；使用统计键） */
  slug: string;
  /** SKILL.md 绝对路径（skillDir 已知时提供；正文去重指纹 stat 源） */
  filePath?: string;
  /** 技能基目录 */
  baseDir?: string;
}

/** 消息预处理结果（system 追加块集合） */
export type AgentMessagePrepResult = {
  /** 触发的技能正文块（./slug 或 /skill: 命中时；inline_body 技能仅含指引，全文走 skillPromptMessage） */
  skillSystemBlock: string | null;
  /** inline_body 技能全文（./slug 或 /skill: 命中时；注入本轮 user 消息而非 system，正文随对话历史裁剪） */
  skillPromptMessage: string | null;
  /** 技能命中寻址信息（使用统计 / usedSkillSlug / 会话正文去重数据源；无命中 null） */
  skillHitInfo: AgentPrepSkillHit | null;
  /** 触发的命令块（/slash 命中时；template 展开或 prompt 说明） */
  slashSystemBlock: string | null;
  /** 规则全文块（存在规则时） */
  rulesSystemBlock: string | null;
  /** 实际发模型的用户文本（前缀已剥离） */
  userText: string;
  /** 设置域规则块（always→glob 命中→manual 顺序合成；无配置规则时为空） */
  configuredRuleBlocks: string[];
  /** 磁盘 glob 规则命中块（frontmatter 显式非恒注入且 @ 路径命中时） */
  diskGlobRuleBlocks: string[];
  /** 技能索引块（未显式 ./slug 触发且存在技能时渲染） */
  skillsIndexBlock: string | null;
  /** 技能索引溢出补发块（user 侧轮次块；调用方启用 overflowSkills 且存在截断尾部时渲染，其余为 null） */
  skillsOverflowBlock: string | null;
  /** 技能索引轮收集的全部技能目录（供工具层按需读取技能全文的白名单根） */
  skillIndexRoots: string[];
  /** 规则可见性清单块（manual/glob 未命中/磁盘按需规则；无内容时为 null） */
  rulesIndexBlock: string | null;
  /** 本轮激活的可读资源根（skill/command 目录绝对路径，正斜杠规范化去重） */
  readableRoots: string[];
  /** 用户文本中 @ 引用收集到的工作区相对路径（glob 规则匹配源） */
  atPaths: string[];
  /** 规则预算降级文案（漏斗超额观测；服务层汇总落日志） */
  ruleBudgetDegradations: string[];
  /** 模型提及委派说明块（本轮新增授权时渲染；无提及或未启用为 null） */
  modelMentionBlock: string | null;
  /** 展开后全量提及（既有 + 新增，按授权顺序；未启用为空） */
  modelMentions: ModelMention[];
  /** 本轮新增模型授权（调用方落 model_mention 条目；空数组=无新增） */
  addedModelMentions: ModelMention[];
  /** 记忆 developer 块（摘要+教训共享预算渲染；未提供记忆输入或零内容为 null） */
  memoryDeveloperBlock: string | null;
  /** 当前上下文段笔记自动注入块（无笔记/空/已被既有前缀包含时 null） */
  contextNotesBlock: string | null;
};

/** 任意 token 边界的用户斜杠命令扫描（内置会话命令仍只认开头） */
const SLASH_COMMAND_ANY_RE = /(^|[\s\n])\/([\w-]+)(?=\s|$)/g;

/** 任意 token 边界的技能 ./slug 扫描 */
const SKILL_TOKEN_ANY_RE = /(^|[\s\n])\.\/([\w-]+)(?=\s|$)/g;

/**
 * 任意 token 边界的裸 /name 技能手势扫描（公开技能名语法）：
 * 一段空白或行首定界 + 裸名或碰撞命名空间 <ns>/<name>（恰一段 /）。
 * 第二个 / 或任何非边界字符中断匹配，使文件路径（/usr/bin）与分数（5/8）不误报。
 */
const SKILL_GESTURE_ANY_RE = /(^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)?)(?=\s|$)/g;

/** 剥离命中 token 并合并前后正文（空白折叠） */
function joinAroundToken(text: string, start: number, end: number): string {
  return `${text.slice(0, start)} ${text.slice(end)}`.replace(/\s+/g, ' ').trim();
}

/**
 * 匹配用户斜杠命令：优先消息开头，其次任意 token 边界。
 * 命中后剥离命令 token，前后正文合并为参数区（内置会话命令不走本函数）。
 */
export function matchSlashCommand(
  text: string,
  commands: AgentPrepCommand[],
): { command: AgentPrepCommand; rest: string } | null {
  // info 最长匹配（slash 名长度降序）
  const sorted = [...commands].sort((a, b) => b.slash.length - a.slash.length);
  const leading = /^\/([\w-]+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (leading) {
    const hit = sorted.find((c) => c.slash === leading[1]);
    if (hit) {
      return { command: hit, rest: (leading[2] ?? '').trim() };
    }
  }
  // info 任意位置：按 token 边界扫描，命中后剥离该 token
  SLASH_COMMAND_ANY_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SLASH_COMMAND_ANY_RE.exec(text)) !== null) {
    const hit = sorted.find((c) => c.slash === match![2]);
    if (!hit) {
      continue;
    }
    const start = match.index + match[1]!.length;
    const end = start + 1 + match[2]!.length;
    return { command: hit, rest: joinAroundToken(text, start, end) };
  }
  return null;
}

/**
 * 匹配技能 ./slug：优先消息开头，其次任意 token 边界。
 * 命中后剥离技能 token，前后正文合并为参数区。
 */
export function matchSkillPrefix(
  text: string,
  skills: AgentPrepSkill[],
): { skill: AgentPrepSkill; rest: string } | null {
  const leading = /^\.\/([\w-]+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (leading) {
    const skill = skills.find((s) => s.slug === leading[1]);
    if (skill) {
      return { skill, rest: (leading[2] ?? '').trim() };
    }
  }
  // info 任意位置：按 token 边界扫描，命中后剥离该 token
  SKILL_TOKEN_ANY_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SKILL_TOKEN_ANY_RE.exec(text)) !== null) {
    const skill = skills.find((s) => s.slug === match![2]);
    if (!skill) {
      continue;
    }
    const start = match.index + match[1]!.length;
    const end = start + 2 + match[2]!.length;
    return { skill, rest: joinAroundToken(text, start, end) };
  }
  return null;
}

/**
 * 匹配裸 /name 技能手势（公开技能语法第三级触发；/skill: 与 ./slug 未命中时兜底）：
 * 消息中任意 token 边界的 /name 与技能 slug/name 命中即触发。
 * 命中后**不剥离** token（手势是调用声明而非待执行正文，保留原语义供 slash 分支互斥判定），
 * 前后正文合并为参数区。
 */
export function matchSkillGesture(
  text: string,
  skills: AgentPrepSkill[],
): { skill: AgentPrepSkill; gestureName: string; rest: string } | null {
  if (!text.includes('/')) {
    return null;
  }
  SKILL_GESTURE_ANY_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SKILL_GESTURE_ANY_RE.exec(text)) !== null) {
    const gestureName = match[2]!;
    // info 手势名命中优先整名（slug/展示名）；命名空间 <ns>/<name> 再按最后一段命中——
    // 插件技能的公开手势即 /插件ns/技能名，清单条目只携带去命名空间的 slug/展示名
    const lastSegment = gestureName.includes('/') ? gestureName.split('/').pop()! : gestureName;
    const skill =
      skills.find((s) => s.slug === gestureName) ??
      skills.find((s) => s.name === gestureName) ??
      skills.find((s) => s.slug === lastSegment) ??
      skills.find((s) => s.name === lastSegment);
    if (!skill) {
      continue;
    }
    const start = match.index + match[1]!.length;
    const end = start + 1 + gestureName.length;
    return { skill, gestureName, rest: joinAroundToken(text, start, end) };
  }
  return null;
}

/**
 * 设置域 skills 宽松归一（AgentPrepSkill 契约）：
 * slug 剥 `./` 前缀、正文剥 frontmatter、无正文时 description 兜底
 * （保证 skillSystemBlock 始终有可执行说明）；缺 slug 或全空丢弃。
 * 输入为设置存储 agent.skills 的宽松形状（与渲染端 AgentSkill 契约同构）。
 */
export function normalizeUserSkillsRaw(raw: unknown): AgentPrepSkill[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: AgentPrepSkill[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const rec = item as Record<string, unknown>;
    if (rec.enabled === false) {
      continue;
    }
    const slug =
      typeof rec.slug === 'string' ? rec.slug.replace(/^\.\//, '').trim() : '';
    if (!slug) {
      continue;
    }
    const rawContent = typeof rec.content === 'string' ? rec.content : '';
    const description =
      typeof rec.description === 'string' ? rec.description.trim() : '';
    const content = stripFrontmatter(rawContent).trim() || description;
    if (!content) {
      continue;
    }
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const baseDir =
      typeof rec.skillBaseDirAbs === 'string' && rec.skillBaseDirAbs.trim()
        ? rec.skillBaseDirAbs.trim()
        : undefined;
    out.push({
      slug,
      content,
      ...(name ? { name } : {}),
      ...(description ? { description } : {}),
      ...(baseDir ? { skillDir: baseDir } : {}),
    });
  }
  return out;
}

/**
 * 宏替换（$ARGUMENTS / {{args}} / {{input}} 统一填充）
 *
 * 未声明位置参数时只做整串替换，正文中的字面 `$1` 等保持原样；
 * 声明位置参数时先按引号感知分词，再替换 $1/$2/$@/$@[n:m]，最后填充模板变量；
 * 位置与切片替换统一按 Unicode 码点计算，emoji/CJK/组合字符不会被 UTF-16 下标截断。
 * @param body 命令正文模板
 * @param args 命令参数原文
 * @param options positional=启用位置占位；strict=严格引号解析
 * @returns 展开后的命令正文
 */
export function renderCommandBody(
  body: string,
  args: string,
  options?: { positional?: boolean; strict?: boolean },
): string {
  let rendered = body;
  if (options?.positional) {
    const tokens = parseCommandArgs(args, { strict: options.strict });
    rendered = substituteArgs(rendered, tokens);
  } else {
    rendered = rendered.replace(/\$ARGUMENTS/g, args);
  }
  return rendered.replace(/\{\{args\}\}/gi, args).replace(/\{\{input\}\}/gi, args);
}

/** side:true 文件命令解析结果 */
export interface SideCommandResolution {
  /** 命中的文件命令 */
  command: AgentPrepCommand;
  /** 已按参数展开的侧问正文 */
  question: string;
}

/**
 * 解析 side:true 文件命令：命中命令且 side=true 时把正文展开为侧问问题。
 * 无命中或命令未声明 side 时返回 null（调用方继续普通轮次）。
 * @param text 用户原始输入（含 /slash 与参数）
 * @param commands 已合并的命令清单（设置域/磁盘/插件）
 * @returns 侧问问题与命令；不适用时 null
 */
export function resolveSideCommandQuestion(
  text: string,
  commands: AgentPrepCommand[],
): SideCommandResolution | null {
  const hit = matchSlashCommand(text, commands);
  if (!hit || hit.command.side !== true) {
    return null;
  }
  const body = stripFrontmatter(hit.command.body);
  let rendered = renderCommandBody(body, hit.rest, {
    positional: hit.command.positionalArgs === true,
  });
  if (hit.command.commandDir) {
    rendered = rendered.replace(
      /\$\{CLAUDE_SKILL_DIR\}/g,
      hit.command.commandDir.replace(/\\/g, '/'),
    );
  }
  return { command: hit.command, question: rendered.trim() };
}

/** 魔法关键词合法集合（精确小写独立词；eval kernel 类关键词不适用单代理语义） */
const MAGIC_KEYWORDS: readonly string[] = [
  'ultrathink',
  'orchestrate',
  CHILLAX_MAGIC_KEYWORD,
];

/** 关键词独立词形边界（左侧禁字母/数字/下划线/`/.\\-@(){:；右侧禁字母/数字/下划线/./(\\-） */
const KEYWORD_BOUNDARY_RE = (keyword: string): RegExp => {
  const left = '(?<![a-zA-Z0-9_\\/.\\\\\\-@(){:])';
  const right = '(?![a-zA-Z0-9_.)(\\-])';
  return new RegExp(`${left}${keyword}${right}`, 'g');
};

/** 剥离代码围栏/行内代码/HTML 注释与标签内容（关键词在这些区间不触发） */
function stripCodeRegions(text: string): string {
  return (
    text
      // info 围栏代码块（``` 或 ~~~）
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/~~~[\s\S]*?~~~/g, ' ')
      // info 行内代码 span
      .replace(/`[^`\n]*`/g, ' ')
      // info HTML/XML 注释与标签整体
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[a-zA-Z/][^>]*>/g, ' ')
  );
}

/**
 * 魔法关键词检测（纯函数）：精确小写独立词匹配，代码区不触发，标点紧邻可触发。
 * 返回按文本出现顺序去重的命中列表。
 */
export function detectMagicKeywords(text: string): string[] {
  if (!text) {
    return [];
  }
  const prose = stripCodeRegions(text);
  const hits: string[] = [];
  for (const keyword of MAGIC_KEYWORDS) {
    const re = KEYWORD_BOUNDARY_RE(keyword);
    if (re.test(prose)) {
      hits.push(keyword);
    }
  }
  return hits;
}

/** 魔法关键词 → 当轮隐藏指令文本（与内置 notice 语义一致） */
const MAGIC_KEYWORD_NOTICES: Record<string, string> = {
  ultrathink: 'Multi-step reasoning: think carefully through the problem before responding.',
  orchestrate:
    'Orchestration request: decompose the task, delegate substantial independent work to subagents in parallel, verify each phase, and continue in the same turn until the request is verifiably complete.',
  [CHILLAX_MAGIC_KEYWORD]:
    'Light touch: keep reasoning brief and take the most direct path; skip exhaustive exploration and speculative extras.',
};

/**
 * 魔法关键词隐藏提示块渲染（<system-notice> 包裹；空命中返回 null 不注入）。
 * 用户文本保持原样可见，notice 仅当轮生效。
 */
export function renderMagicKeywordNotice(keywords: string[]): string | null {
  const parts = keywords
    .map((k) => MAGIC_KEYWORD_NOTICES[k])
    .filter((t): t is string => Boolean(t));
  if (parts.length === 0) {
    return null;
  }
  return `<system-notice>\n${parts.join('\n')}\n</system-notice>`;
}

/**
 * 规则全文块渲染（主轮与子代理基座共用）：
 * 块头标注来源目录清单（「从项目导入的规则」语义），逐条路径见各行；
 * 每条正文注入前补闭合自身结尾未闭合的代码围栏，避免后续系统提示段被当作代码块。
 */
export function renderRulesSystemBlock(rules: AgentPrepRule[]): string | null {
  return rules.length > 0
    ? [
        `【项目规则】（${rules.length} 条；来源 AGENTS.md、.yuna/rules、.claude/rules、.cursor/rules、.opencode/rules、CLAUDE.md；请遵循）`,
        ...rules.map((r) => `--- ${r.relPath} ---\n${closeUnclosedCodeFence(r.content)}`),
      ].join('\n\n')
    : null;
}

/** 根级上下文文件：始终全文注入（与工具目录内规则区分） */
const ROOT_FULL_CONTEXT_FILES = new Set([
  'AGENTS.md',
  'CLAUDE.md',
  '.claude/CLAUDE.md',
  '.cursorrules',
  '.clinerules',
  '.github/copilot-instructions.md',
  '.gemini/GEMINI.md',
  '.codex/AGENTS.md',
  '.yuna/APPEND_SYSTEM.md',
]);

/**
 * 判定是否根级上下文文件（始终全文注入）
 * @param relPath 规则相对路径
 */
function isRootFullContextRule(relPath: string): boolean {
  return ROOT_FULL_CONTEXT_FILES.has(relPath.replace(/\\/g, '/'));
}

/**
 * 磁盘规则分桶：按 frontmatter 元数据拆为恒注入 / glob 匹配 / 清单可见三桶。
 * 仅 alwaysApply: true 或根级上下文文件恒注入；未声明或 false 时有 globs 走路径匹配，
 * 无 globs 仅进清单（按需读取），避免规则目录内未声明文件静默占满系统前缀。
 */
export interface BucketDiskRulesOptions {
  /** 当前会话代理名；缺省不做代理作用域过滤 */
  agentName?: string;
}

export function bucketDiskRules(
  rules: AgentPrepRule[],
  options: BucketDiskRulesOptions = {},
): {
  alwaysRules: AgentPrepRule[];
  globRules: AgentPrepRule[];
  rulebookRules: AgentPrepRule[];
  conditionRules: AgentPrepRule[];
} {
  const alwaysRules: AgentPrepRule[] = [];
  const globRules: AgentPrepRule[] = [];
  const rulebookRules: AgentPrepRule[] = [];
  const conditionRules: AgentPrepRule[] = [];
  for (const rule of rules) {
    // info 显式停用规则任何桶都不进，避免禁用规则继续注入
    if (rule.enabled === false) {
      continue;
    }
    // info 代理作用域不匹配的规则不参与静态注入（与条件注入同一套 glob 口径）
    if (
      !ruleAppliesToAgent(
        { name: rule.name ?? rule.relPath, agents: rule.agents },
        options.agentName,
      )
    ) {
      continue;
    }
    // info 条件规则交给条件注入通道，不进入静态桶，避免重复注入
    if (rule.condition) {
      conditionRules.push(rule);
      continue;
    }
    if (rule.alwaysApply === true || isRootFullContextRule(rule.relPath)) {
      alwaysRules.push(rule);
    } else if (rule.globPatterns && rule.globPatterns.length > 0) {
      globRules.push(rule);
    } else {
      rulebookRules.push(rule);
    }
  }
  return { alwaysRules, globRules, rulebookRules, conditionRules };
}

/**
 * 磁盘规则恒注入块渲染：分桶取 always → 段落级去重（先到先得）→ 聚合预算 → 渲染。
 * 去重与预算的降级/剔除信息一并返回，供索引块吸收（被包含副本直接剔除；超预算条目索引化）。
 * @param rules 磁盘规则全量（内部分桶取恒注入桶）
 * @param dedupeSources 其他注入源正文（外部已注入内容，用于跨来源去重；缺省仅规则互去重）
 * @returns 恒注入块文本、被包含剔除数、超预算降级条目与降级文案
 */
export function renderDiskAlwaysRules(
  rules: AgentPrepRule[],
  dedupeSources: Array<string | null | undefined> = [],
): { block: string | null; dedupedCount: number; demotedRules: AgentPrepRule[]; degradations: string[] } {
  const { alwaysRules } = bucketDiskRules(rules);
  const kept = dedupeAlwaysApplyRulesWithSources(alwaysRules, dedupeSources);
  const { rules: budgeted, demotedRules, degradations } = enforceRulesTotalBudget(kept);
  return {
    block: renderRulesSystemBlock(budgeted),
    dedupedCount: alwaysRules.length - kept.length,
    demotedRules,
    degradations,
  };
}

/** 磁盘规则恒注入块（主轮与子代理基座共用兼容入口：仅取块文本，降级信息由索引路径吸收） */
export function renderDiskAlwaysRulesBlock(rules: AgentPrepRule[]): string | null {
  return renderDiskAlwaysRules(rules).block;
}

/** 磁盘 glob 规则命中块渲染（atPaths 任一路径命中任一模式即注入，块头用 relPath 便于溯源；正文注入前补闭合围栏） */
export function renderDiskGlobRuleBlocks(
  rules: AgentPrepRule[],
  atPaths: string[],
): string[] {
  if (atPaths.length === 0) {
    return [];
  }
  const blocks: string[] = [];
  for (const r of rules) {
    if (!r.globPatterns?.length) {
      continue;
    }
    if (r.globPatterns.some((p) => atPaths.some((path) => pathMatchesGlobCore(path, p)))) {
      blocks.push(`#### Rule（路径匹配）: ${r.relPath}\n${closeUnclosedCodeFence(r.content)}`);
    }
  }
  return blocks;
}

/**
 * 规则可见性清单块（G2）：磁盘 rulebook + 未命中磁盘 glob + 设置域 manual + 未命中设置域 glob。
 * 作用是让模型知道存在哪些非恒注入规则，便于建议用户 @ 引用文件或 @rule 显式调用；
 * 全部为空时返回 null（不注入）。
 */
export function renderRulesIndexBlock(args: {
  diskRulebookRules: AgentPrepRule[];
  unmatchedDiskGlobRules?: AgentPrepRule[];
  configuredRules: AgentConfiguredRule[];
  matchedConfiguredGlobNames: ReadonlySet<string>;
  /** 聚合预算超限降级的恒注入规则（渲染为可回读索引条目） */
  demotedRules?: AgentPrepRule[];
}): string | null {
  const sections: string[] = [];
  const manualNames = args.configuredRules
    .filter((r) => r.enabled && r.scope === 'manual')
    .map((r) => `\`@rule:${r.name}\``);
  if (manualNames.length > 0) {
    sections.push(`- 手动规则（用户 \`@rule:名称\` 显式调用）：${manualNames.join('、')}`);
  }
  const unmatchedGlobs = args.configuredRules
    .filter(
      (r) =>
        r.enabled &&
        r.scope === 'glob' &&
        r.globPattern?.trim() &&
        !args.matchedConfiguredGlobNames.has(r.name),
    )
    .map((r) => `${r.name}（globs: ${r.globPattern}）`);
  if (unmatchedGlobs.length > 0) {
    sections.push(
      `- 路径规则（用户 @ 引用命中路径后自动注入，本轮未命中）：${unmatchedGlobs.join('、')}`,
    );
  }
  const unmatchedDiskGlobEntries = (args.unmatchedDiskGlobRules ?? []).map(
    (r) => `${r.relPath}${r.description ? ` — ${r.description}` : ''}（globs: ${r.globPatterns?.join(', ')}）`,
  );
  // info 预算降级条目：正文超注入预算，提示模型按需回读全文
  const demotedEntries = (args.demotedRules ?? []).map(
    (r) =>
      `${r.relPath}${r.description ? ` — ${r.description}` : ''}（正文超出注入预算，可用 read_file 读取全文）`,
  );
  const rulebookEntries = [
    ...unmatchedDiskGlobEntries,
    ...demotedEntries,
    ...args.diskRulebookRules.map(
      (r) => `${r.relPath}${r.description ? ` — ${r.description}` : ''}`,
    ),
  ];
  if (rulebookEntries.length > 0) {
    sections.push(
      `- 按需读取的规则文件（编辑相关目录前可先用 read_file 读取）：${rulebookEntries.join('、')}`,
    );
  }
  if (sections.length === 0) {
    return null;
  }
  return `【可用规则索引】（未恒注入的规则；涉及相关内容时可提示用户启用或按需读取）\n${sections.join('\n')}`;
}

/** 祖先/用户级上下文收集选项（缺省在提供 workspaceRoot 时启用；enabled:false 回退旧路径） */
export interface AgentAncestorContextInput {
  /** 是否启用祖先/用户级上下文收集（缺省启用） */
  enabled?: boolean;
  /** 用户主目录（缺省 os.homedir()） */
  home?: string;
  /** 仓库根锚点（缺省取 workspaceRoot） */
  repoRoot?: string;
  /** 用户级上下文目录（缺省 ~/.yuna） */
  userDirs?: readonly string[];
  /** contextFiles.extra 额外文件名（additive） */
  extraNames?: readonly string[];
  /** 额外文件名的设置来源层（project/path 启用用户目录门禁；缺省保持旧行为） */
  extraProvenance?: ExtraContextProvenance;
  /** 禁用来源 provider 列表 */
  disabledProviders?: readonly string[];
  /** 禁用文件 basename 列表 */
  disabledNames?: readonly string[];
  /** 文件读取覆盖（缺省 fs 读取 + mtime/size 签名缓存） */
  readFile?: (absPath: string) => string | null;
  /** 路径运算覆盖（单测注入 posix 语义） */
  pathOps?: Partial<AncestorPathOps>;
}

/** 祖先上下文默认读取器（mtime/size 签名失效，写后重读） */
const defaultAncestorReader = createFsAncestorReader();

/** 默认用户级上下文目录（~/.yuna） */
function defaultUserContextDirs(): string[] {
  return [path.join(os.homedir(), '.yuna')];
}

/**
 * 把收集到的祖先/用户级上下文转为恒注入规则：
 * 根级 AGENTS.md 等项目条目已由既有规则加载器全文加载，此处仅保留祖先、用户级与根级 additive；
 * 被既有规则正文包含的条目按段落包含去重剔除（近 cwd 更权威）。
 * @returns 恒注入规则与读取告警
 */
function buildAncestorContextRules(args: {
  workspaceRoot: string;
  options: AgentAncestorContextInput;
  existingRules: readonly AgentPrepRule[];
}): { rules: AgentPrepRule[]; warnings: string[] } {
  const { workspaceRoot, options, existingRules } = args;
  const collected: AncestorContextResult = collectAncestorContext({
    cwd: workspaceRoot,
    repoRoot: options.repoRoot ?? workspaceRoot,
    home: options.home ?? os.homedir(),
    userDirs: options.userDirs ?? defaultUserContextDirs(),
    extraNames: options.extraNames,
    extraProvenance: options.extraProvenance,
    disabledProviders: options.disabledProviders,
    disabledNames: options.disabledNames,
    readFile: options.readFile ?? defaultAncestorReader,
    pathOps: options.pathOps,
  });
  // info 根级 AGENTS.md 等已由既有规则加载器全文加载，此处只保留祖先、用户级与根级 additive（RULES.md/extra）
  const usable = collected.files.filter(
    (file) => file.level === 'user' || file.additive === true || (file.depth ?? 0) > 0,
  );
  const rules: AgentPrepRule[] = usable.map((file) => ({
    relPath: file.path.replace(/\\/g, '/'),
    name: path.basename(file.path),
    content: file.content,
    alwaysApply: true,
    source: file.level === 'user' ? 'user' : 'workspace',
  }));
  const kept = dedupeAlwaysApplyRules(
    rules.map((rule) => ({ name: rule.relPath, content: rule.content, path: rule.relPath })),
    existingRules.map((rule) => rule.content),
  );
  const keptPaths = new Set(kept.map((rule) => rule.name));
  return { rules: rules.filter((rule) => keptPaths.has(rule.relPath)), warnings: collected.warnings };
}

/**
 * 消息预处理主入口
 * 优先级：/skill:<name> > 技能 ./slug > 斜杠命令 /slash > 无触发（按需规则全文恒注入）
 * 设置域规则三 scope：manual @rule 标记剥离 → @ 路径收集 → always/glob/manual 块合成；
 * 可读资源根：skill/command 命中目录收集（供工具层只读白名单）。
 */
export function prepareAgentUserTurn(args: {
  userText: string;
  commands: AgentPrepCommand[];
  skills: AgentPrepSkill[];
  rules: AgentPrepRule[];
  /** 设置域规则（三 scope；缺省视为无配置规则） */
  configuredRules?: AgentConfiguredRule[];
  /** 工作区已知相对路径（@ 引用收集与 glob 规则匹配源；缺省跳过收集） */
  workspaceFiles?: string[];
  /** 工作区根（提供时规则注入前执行规则内 @ 引用内联展开；缺省跳过、输出字节不变） */
  workspaceRoot?: string;
  /** 规则 @ 引用文件读取注入（缺省用 atImportCore 内置同步读取） */
  ruleImportReader?: (absPath: string) => string | null;
  /** 祖先/用户级上下文收集（提供 workspaceRoot 时生效；enabled:false 回退旧路径） */
  ancestorContext?: AgentAncestorContextInput;
  /** 溢出保底阶梯：恒注入规则强制降级为索引（规则全文块置空，全部条目索引化） */
  degradeRulesToIndex?: boolean;
  /** 记忆 developer 块输入（摘要+教训；缺省不渲染记忆块，输出零变化） */
  memoryDeveloper?: {
    /** 记忆摘要段 */
    summary?: string;
    /** 沉淀教训段 */
    learned?: string;
    /** 注入共享 token 预算（缺省取注入面默认预算） */
    tokenLimit?: number;
  };
  /** 当前上下文段笔记自动注入输入（缺省不注入，输出零变化） */
  contextNotes?: {
    /** 当前段笔记正文（空/空白视为无笔记） */
    text?: string;
    /** 注入正文 UTF-8 字节上限（缺省 8 KiB） */
    maxBytes?: number;
  };
  /** 模型提及消费（缺省不解析提及，输出零变化） */
  modelMentions?: {
    /** 可提及模型条目清单（真实设置快照注入） */
    models: readonly ModelMentionCandidate[];
    /** 会话分支内既有授权（伪名与 selector 复用依据；缺省视为无） */
    existingMentions?: readonly ModelMention[];
    /** 已占用伪名（继承记录等；缺省视为无） */
    takenAgents?: readonly string[];
  };
  /** 技能路由提示（key → 压缩 hint；透传索引渲染，缺省全部用原描述零变化） */
  skillHints?: ReadonlyMap<string, string>;
  /** 技能索引溢出补发启用与覆盖清单（W3；缺省不渲染补发块，输出零变化） */
  overflowSkills?: {
    /** 调用方判定的溢出清单（非空时优先于内部主索引渲染得到的省略尾部） */
    skills?: AgentPrepSkill[];
    /** 溢出清单相关性排序用用户文本（缺省用本轮最终 userText） */
    userText?: string;
  };
}): AgentMessagePrepResult {
  const { commands, skills } = args;
  // info 0.-1 记忆 developer 块渲染（摘要+教训共享预算；未提供输入时保持 null，输出零变化）
  const memoryDeveloperBlock = args.memoryDeveloper
    ? (renderMemoryDeveloperBlock(args.memoryDeveloper) ?? null)
    : null;
  // info 0. 规则文件 @ 引用内联展开（注入前统一执行；无工作区根或无 @ 命中时原对象透传、输出字节不变）
  const ruleImportPass = args.workspaceRoot
    ? expandRuleImportsForRules(args.rules, {
        workspaceRoot: args.workspaceRoot,
        reader: args.ruleImportReader,
      })
    : { rules: args.rules, warnings: [] as string[] };
  // info 0.2 祖先与用户级上下文收集（提供 workspaceRoot 时启用；enabled:false 回退旧路径）：
  // info 恒注入规则并入规则清单头部（用户级在前、祖先远→近），根级条目由既有加载器负责不重复
  const ancestorPass =
    args.workspaceRoot && args.ancestorContext?.enabled !== false
      ? buildAncestorContextRules({
          workspaceRoot: args.workspaceRoot,
          options: args.ancestorContext ?? {},
          existingRules: args.rules,
        })
      : { rules: [] as AgentPrepRule[], warnings: [] as string[] };
  const rules =
    ancestorPass.rules.length > 0 ? [...ancestorPass.rules, ...ruleImportPass.rules] : ruleImportPass.rules;
  let userText = args.userText;
  // info 0.5 模型提及归一化：@model: 标记 → 授权标签（未启用或无标记时原文本透传，输出字节不变）
  const mentionPass = args.modelMentions
    ? expandModelMentions({
        text: userText,
        models: args.modelMentions.models,
        existingMentions: args.modelMentions.existingMentions,
        takenAgents: args.modelMentions.takenAgents,
      })
    : { text: userText, mentions: [] as ModelMention[], addedMentions: [] as ModelMention[] };
  userText = mentionPass.text;
  // info 委派说明块仅随本轮新增授权发射（已知伪名不重复说明）
  const modelMentionBlock = renderModelMentionNotice(mentionPass.addedMentions);
  let skillSystemBlock: string | null = null;
  // info inline_body 技能全文（注入本轮 user 消息，非 system）
  let skillPromptMessage: string | null = null;
  let slashSystemBlock: string | null = null;
  const readableRootDirs: Array<string | undefined> = [];

  // info 1. 技能触发判定，优先级 /skill:<name> > ./slug > /slash：
  // info /skill: 先经 parseSkillInvocation 解析（开头式/嵌式），命中清单技能
  // info （name 精确整名比对含命名空间，再按 slug）走与 ./slug 同一条注入分支；
  // info token 已被解析（rest=args），正文剥 token 后替换 userText
  const skillInvocation = parseSkillInvocation(userText);
  let skillHit: { skill: AgentPrepSkill; rest: string } | null = null;
  if (skillInvocation) {
    const matched =
      skills.find((s) => (s.name ?? s.slug) === skillInvocation.name) ??
      skills.find((s) => s.slug === skillInvocation.name);
    if (matched) {
      skillHit = { skill: matched, rest: skillInvocation.args };
    }
    // info /skill: 未命中清单技能时不短路（正文原样保留，不阻断后续 ./slug 与 slash 命令判定）
  }
  if (!skillHit) {
    // info 技能 ./slug 前缀触发（命中则剥前缀；正文经 read skill://<name> 按需读取——
    // info 正文不再全文进 system，改为触发指引 + 描述以节省 system 预算，并经内部 URL 传输层按需读取）
    skillHit = matchSkillPrefix(userText, skills);
  }
  if (!skillHit) {
    // info 裸 /name 手势触发（公开技能语法第三级；/skill: 与 ./slug 均未命中时兜底）：
    // info 用户直接以 /技能名 声明调用，命中清单技能即注入全文正文（见下方 skillHit 分支），
    // info 不依赖模型主动 read skill://——这是「指定了技能但模型直接推进任务」缺陷的修复点
    // info slash 命令互斥：本地 slash 命令命中时手势让位（既有优先级保持，防回归）——
    // info 仅当同一 token 不是已注册 slash 命令时才作为技能手势消费
    const gestureHit = matchSkillGesture(userText, skills);
    if (gestureHit && !matchSlashCommand(userText, commands)) {
      skillHit = gestureHit;
    }
  }
  // info 命中技能寻址信息（服务层使用统计 / usedSkillSlug / 会话正文去重的统一数据源）
  const skillHitInfo: AgentPrepSkillHit | null = skillHit
    ? {
        name: skillHit.skill.name || skillHit.skill.slug,
        slug: skillHit.skill.slug,
        ...(skillHit.skill.skillDir
          ? {
              filePath: `${skillHit.skill.skillDir.replace(/[\\/]+$/, '')}/SKILL.md`,
              baseDir: skillHit.skill.skillDir,
            }
          : {}),
      }
    : null;
  if (skillHit) {
    // info 空参占位：仅 ./slug 无正文时 userText 不能为空串（部分 provider 拒收空消息）
    userText =
      skillHit.rest.length > 0
        ? skillHit.rest
        : '（已调用 Skill，请先按系统指引读取技能正文再执行。）';
    // info 触发指引块：技能名 + 描述 + skill:// 读取指引（不再内联 SKILL.md 全文）
    // info inline_body 技能例外：全文注入本轮 user 消息（skillPromptMessage），正文进对话而非
    // system——system 每轮请求恒定重复计费且无法被上下文压缩老化，user 消息随历史自然裁剪
    const skillName = skillHit.skill.name || skillHit.skill.slug;
    const skillHeader = `#### Skill: ${skillName}`;
    // info 手势触发与 inline_body 同通道：全文随 user 消息注入（不依赖模型主动 read skill://），
    // info 手势是用户显式点名技能，正文缺失会导致「指定了技能但模型直接推进任务」
    const gestureFullBody = skillHit.skill.inlineBody || skillHit.skill.content.trim().length > 0;
    if (gestureFullBody && skillHit.skill.content) {
      // info system 侧仅留触发头 + 资源读取指引（极小），全文经 user 消息通道注入
      skillSystemBlock = [
        skillHeader,
        skillHit.skill.description ?? '',
        `技能正文已随本轮用户消息注入（「User invoked the "${skillName}" skill」段）；技能目录内资源（scenes/tokens/templates 等）经 skill://<name>/<path> 读取。`,
        `技能目录：${skillHit.skill.skillDir ?? '（未知）'}`,
      ]
        .filter((part) => part.length > 0)
        .join('\n\n');
      // info 正文经 user-invocation 渲染器产出：触发来源声明 + 全文 + 技能目录相对路径解析指引
      skillPromptMessage = renderSkillPromptMessage(
        {
          name: skillName,
          filePath: `${(skillHit.skill.skillDir ?? '').replace(/[\\/]+$/, '')}/SKILL.md`,
          baseDir: skillHit.skill.skillDir ?? '',
        },
        { args: skillHit.rest, prompt: userText },
        skillHit.skill.content,
        'user',
      ).message;
    } else {
      skillPromptMessage = null;
      skillSystemBlock = [
        skillHeader,
        skillHit.skill.description ?? '',
        `技能正文经 read skill://${skillName} 获取（SKILL.md 全文）；技能目录内资源经 skill://<name>/<path> 读取。`,
        `技能目录：${skillHit.skill.skillDir ?? '（未知）'}`,
      ]
        .filter((part) => part.length > 0)
        .join('\n\n');
    }
    // info 技能目录纳入本轮可读资源根
    readableRootDirs.push(skillHit.skill.skillDir);
  } else {
    // info 2. 斜杠命令 /slash 触发
    const slashHit = matchSlashCommand(userText, commands);
    if (slashHit) {
      const body = stripFrontmatter(slashHit.command.body);
      if (slashHit.command.invocation === 'prompt') {
        // info prompt 模式：剥离 slash 前缀 + $ARGUMENTS 填充 rest + 空参 fallback
        let rendered = renderCommandBody(
          body,
          slashHit.rest.length > 0 ? slashHit.rest : '(none)',
          { positional: slashHit.command.positionalArgs === true },
        );
        if (slashHit.command.commandDir) {
          rendered = rendered.replace(
            /\$\{CLAUDE_SKILL_DIR\}/g,
            slashHit.command.commandDir.replace(/\\/g, '/'),
          );
        }
        slashSystemBlock = [
          `#### Slash command: /${slashHit.command.slash}${
            slashHit.command.description ? `\n${slashHit.command.description}` : ''
          }`,
          rendered.trim(),
        ].join('\n\n');
        userText =
          slashHit.rest.length > 0
            ? slashHit.rest
            : `Execute the /${slashHit.command.slash} workflow.`;
      } else {
        // info template 模式：宏展开整段替换用户文本（$ARGUMENTS/{{args}}/{{input}} 填充）
        userText = renderCommandBody(body, slashHit.rest, {
          positional: slashHit.command.positionalArgs === true,
        });
        slashSystemBlock = null;
      }
      // info 命令目录纳入本轮可读资源根
      readableRootDirs.push(slashHit.command.commandDir);
    }
  }

  // info 3. 设置域 manual 规则：@rule: 标记剥离并渲染正文块
  const configuredRules = args.configuredRules ?? [];
  const { userText: afterManual, manualBlocks } = applyManualRuleInvocationsCore(
    userText,
    configuredRules,
  );
  userText = afterManual;

  // info 4. @ 工作区路径收集（基于最终用户文本；glob 规则匹配源）
  const atPaths = args.workspaceFiles
    ? collectAtWorkspacePathsInText(userText, args.workspaceFiles)
    : [];

  // info 5. 磁盘规则分桶注入：always 恒注入（分桶 + 段落级去重 + 聚合预算后渲染）；
  // info 显式非恒注入按 globs 命中或进清单；设置域 always 正文作为去重外部源（跨来源先到先得）
  const { globRules: diskGlobRules, rulebookRules: diskRulebookRules } =
    bucketDiskRules(rules);
  const rulesRender = renderDiskAlwaysRules(
    rules,
    configuredRules
      .filter((r) => r.enabled && r.scope === 'always')
      .map((r) => r.content),
  );
  // info 溢出保底阶梯：规则全文块置空，恒注入与降级条目全部并入索引（read_file 可回读）
  const rulesSystemBlock = args.degradeRulesToIndex ? null : rulesRender.block;
  const degradedAlwaysRules = args.degradeRulesToIndex
    ? bucketDiskRules(rules).alwaysRules
    : [];

  // info 6. 设置域规则块合成：always 恒注入 → glob 命中 → manual（buildAgentSystemAppend 顺序）；
  // info 单条正文截断（设置存储内容不受控）+ 聚合预算（防多条规则叠加膨胀）
  const configuredRuleBudget = enforceConfiguredRuleBlocksBudget(
    [
      ...renderAlwaysRuleBlocks(configuredRules),
      ...renderGlobMatchedRuleBlocks(configuredRules, atPaths),
      ...manualBlocks,
    ].map((block) => {
      // info 块结构固定为「头行\n正文」，按首个换行拆分只截正文（头行含规则名恒保留）
      const sep = block.indexOf('\n');
      if (sep < 0) {
        return block;
      }
      const head = block.slice(0, sep);
      const body = block.slice(sep + 1);
      return `${head}\n${truncateConfiguredRuleContent(body)}`;
    }),
  );
  const configuredRuleBlocks = configuredRuleBudget.blocks;

  // info 7. 磁盘 glob 规则命中块：@ 路径命中时注入全文（相同单条截断 + 聚合预算护栏）
  const matchedDiskGlob = renderDiskGlobRuleBlocks(diskGlobRules, atPaths);
  const diskGlobBudget = enforceConfiguredRuleBlocksBudget(
    matchedDiskGlob.map((block) => {
      const sep = block.indexOf('\n');
      if (sep < 0) {
        return block;
      }
      const head = block.slice(0, sep);
      const body = block.slice(sep + 1);
      return `${head}\n${truncateConfiguredRuleContent(body)}`;
    }),
  );
  const diskGlobRuleBlocks = diskGlobBudget.blocks;

  // info 8. 规则可见性清单（manual / glob 未命中 / 磁盘按需规则 / 预算降级条目），补齐模型对非恒注入规则的感知
  const rulesIndexBlock = renderRulesIndexBlock({
    diskRulebookRules: diskRulebookRules,
    // info 未命中的磁盘 glob 规则同样进清单（命中者已全文注入，不重复列出）
    unmatchedDiskGlobRules:
      matchedDiskGlob.length > 0
        ? diskGlobRules.filter(
            (r) =>
              !r.globPatterns?.some((p) =>
                atPaths.some((path) => pathMatchesGlobCore(path, p)),
              ),
          )
        : diskGlobRules,
    configuredRules,
    matchedConfiguredGlobNames: new Set(
      matchConfiguredGlobRules(configuredRules, atPaths).map((r) => r.name),
    ),
    // info 聚合预算超限条目索引化（不再静默丢弃）；溢出保底时恒注入桶整体并入降级列表
    demotedRules: [...rulesRender.demotedRules, ...degradedAlwaysRules],
  });

  // info 规则预算降级文案汇总（@ 引用展开截断 + 磁盘恒注入 + 设置域块 + 磁盘 glob 块），供服务层观测
  const ruleBudgetDegradations = [
    ...ruleImportPass.warnings,
    ...ancestorPass.warnings,
    ...rulesRender.degradations,
    ...configuredRuleBudget.degradations,
    ...diskGlobBudget.degradations,
  ];

  // info 可读资源根规范化（resolve + 正斜杠 + 大小写不敏感去重）
  const readableRoots = collectPrepReadableRoots(readableRootDirs);

  // info 技能索引明细渲染：块文本与被截断尾部一次产出（W3，避免二次渲染取省略清单）；
  // info 路由提示可选透传（无 hints 时渲染输出字节不变）
  const skillsIndexRender = renderSkillsIndexBlockDetailed(
    skills,
    args.skillHints ? { hints: args.skillHints } : {},
  );
  // info 溢出补发（W3）：调用方启用且存在截断尾部时，补发清单按相关性稳定排序后渲染为
  // user 侧轮次块（一次性补充、本轮之后不重复）；排序仅影响补发条目顺序，主索引字节不受影响
  let skillsOverflowBlock: string | null = null;
  if (args.overflowSkills) {
    const omittedSkills =
      args.overflowSkills.skills && args.overflowSkills.skills.length > 0
        ? args.overflowSkills.skills
        : skillsIndexRender.omittedSkills;
    skillsOverflowBlock = renderSkillsOverflowBlock(
      sortSkillsByRelevance(omittedSkills, args.overflowSkills.userText ?? userText),
    );
  }

  // info 9. 当前上下文段笔记自动注入块：仅非空且未被既有前缀包含时渲染；
  // info 与稳定段同口径去重（规则/技能索引/记忆块），避免同一正文重复占前缀
  const contextNotesBlock = args.contextNotes
    ? renderContextNotesInjectionBlock({
        text: args.contextNotes.text,
        existingPrefixSources: [
          rulesSystemBlock,
          rulesIndexBlock,
          skillsIndexRender.block,
          memoryDeveloperBlock,
          ...configuredRuleBlocks,
          ...diskGlobRuleBlocks,
        ],
        ...(args.contextNotes.maxBytes !== undefined
          ? { maxBytes: args.contextNotes.maxBytes }
          : {}),
      })
    : null;

  return {
    skillSystemBlock,
    skillPromptMessage,
    skillHitInfo,
    slashSystemBlock,
    // info 技能索引常驻：显式触发轮也保留索引（正文走易变尾），
    // info 避免触发轮索引从缓存头消失导致连续两轮 system 前缀都变化；
    // info 路由提示可选透传（无 hints 时渲染输出字节不变）
    skillsIndexBlock: skillsIndexRender.block,
    // info 技能索引根：始终收集全部技能目录（供模型按需读取 SKILL.md 全文）
    skillIndexRoots: collectPrepReadableRoots(skills.map((s) => s.skillDir)),
    // info 技能索引溢出补发块（W3；未启用 overflowSkills 时恒为 null，输出零变化）
    skillsOverflowBlock,
    rulesSystemBlock,
    userText,
    configuredRuleBlocks,
    diskGlobRuleBlocks,
    rulesIndexBlock,
    readableRoots,
    atPaths,
    ruleBudgetDegradations,
    modelMentionBlock,
    modelMentions: mentionPass.mentions,
    addedModelMentions: mentionPass.addedMentions,
    memoryDeveloperBlock,
    contextNotesBlock,
  };
}

/**
 * 设置域规则规范化（宽松校验）：非对象/缺 id/name/content/非法 scope 丢弃；
 * enabled 缺省视为启用；globPattern 仅在字符串非空时保留。
 */
export function normalizeConfiguredRules(raw: unknown): AgentConfiguredRule[] {
	return normalizeConfiguredRulesFromOrigin(raw, 'user').rules.filter(
		// info 兼容既有签名：委托归一后剔除 origin 标记（原消费方不感知来源轨）
		({ origin: _origin, ...rest }) => rest,
	);
}

/** 单条设置域规则校验：合法返回归一条目，非法返回 null（字段语义与既有宽松校验一致） */
function normalizeConfiguredRuleItem(item: unknown): AgentConfiguredRule | null {
	if (!item || typeof item !== 'object') {
		return null;
	}
	const rec = item as Record<string, unknown>;
	const id = typeof rec.id === 'string' ? rec.id.trim() : '';
	const name = typeof rec.name === 'string' ? rec.name.trim() : '';
	const content = typeof rec.content === 'string' ? rec.content.trim() : '';
	const scope = rec.scope;
	if (!id || !name || !content) {
		return null;
	}
	if (scope !== 'always' && scope !== 'glob' && scope !== 'manual') {
		return null;
	}
	const globPattern =
		typeof rec.globPattern === 'string' && rec.globPattern.trim()
			? rec.globPattern.trim()
			: undefined;
	return { id, name, content, scope, globPattern, enabled: rec.enabled !== false };
}

/**
 * 带来源轨的设置域规则归一：逐字段校验 + origin 标记 + 丢弃计数；
 * 非法条目剔除（调用方按 droppedCount 告警），防御 .yuna/agent.json 原样落盘的历史脏数据
 */
export function normalizeConfiguredRulesFromOrigin(
	raw: unknown,
	origin: 'user' | 'project',
): { rules: AgentConfiguredRule[]; droppedCount: number } {
	if (!Array.isArray(raw)) {
		return { rules: [], droppedCount: 0 };
	}
	const rules: AgentConfiguredRule[] = [];
	let droppedCount = 0;
	for (const item of raw) {
		const rule = normalizeConfiguredRuleItem(item);
		if (rule) {
			rules.push({ ...rule, origin });
		} else {
			droppedCount += 1;
		}
	}
	return { rules, droppedCount };
}

/** manual 规则调用标记：@rule:"名称" / @rule:<uuid> / @rule:裸token */
const MANUAL_RULE_RE = /@rule:\s*(?:"([^"]+)"|([a-f0-9-]{36})|([^\s@]+))/gi;

/**
 * 设置域 manual 规则调用：用户文本出现 @rule: 标记时注入对应规则正文并从文本剥离标记
 */
export function applyManualRuleInvocationsCore(
  text: string,
  rules: AgentConfiguredRule[],
): { userText: string; manualBlocks: string[] } {
  const manual = rules.filter((r) => r.enabled && r.scope === 'manual');
  if (!manual.length) {
    return { userText: text, manualBlocks: [] };
  }

  /** 按标记解析规则（id 精确命中或名称大小写不敏感命中） */
  const resolveRule = (key: string): AgentConfiguredRule | undefined => {
    const k = key.trim();
    if (!k) {
      return undefined;
    }
    const lower = k.toLowerCase();
    return manual.find((r) => r.id === k || r.name.trim().toLowerCase() === lower);
  };

  const blocks: string[] = [];
  const userText = text
    .replace(
      MANUAL_RULE_RE,
      (_full, q1: string | undefined, q2: string | undefined, q3: string | undefined) => {
        const key = (q1 ?? q2 ?? q3 ?? '').trim();
        const rule = resolveRule(key);
        if (rule) {
          blocks.push(
            `#### Rule（手动 @rule）: ${ruleNameWithOrigin(rule.name, rule.origin)}\n${rule.content}`,
          );
        } else {
          blocks.push(
            `#### Rule（手动 @rule）: 未找到匹配项 "${key}"\n（请检查规则 id 或名称是否与设置中 Manual 规则一致。）`,
          );
        }
        return ' ';
      },
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { userText, manualBlocks: blocks };
}

/** glob 编译正则缓存（模式级复用；防每轮重复编译） */
const globReCache = new Map<string, RegExp>();

/**
 * 相对路径 glob 匹配：完整路径优先、basename 兜底两级
 */
export function pathMatchesGlobCore(relPath: string, pattern: string): boolean {
  const norm = relPath.replace(/\\/g, '/');
  const pat = pattern.replace(/\\/g, '/').trim();
  if (!pat) {
    return false;
  }
  let re = globReCache.get(pat);
  if (!re) {
    // info minimatch v3 makeRe 模式非法时返回 false（不抛异常）
    const compiled = minimatchMakeRe(pat, {
      dot: true,
      nocase: process.platform === 'win32',
    });
    if (!compiled) {
      return false;
    }
    re = compiled;
    // info 简单容量控制：超限淘汰最早条目，防病态模式集合无限膨胀
    if (globReCache.size >= 200) {
      const first = globReCache.keys().next().value;
      if (first !== undefined) {
        globReCache.delete(first);
      }
    }
    globReCache.set(pat, re);
  }
  if (re.test(norm)) {
    return true;
  }
  const base = norm.split('/').pop() ?? norm;
  return re.test(base);
}

/** 规则名来源标注（project 轨追加「（项目级）」；user 轨维持原样） */
function ruleNameWithOrigin(name: string, origin: AgentConfiguredRule['origin']): string {
  return origin === 'project' ? `${name}（项目级）` : name;
}

/** 单条设置域规则正文字符上限（设置存储内容不受控，粘贴超长规则同样撑爆前缀） */
export const CONFIGURED_RULE_CONTENT_MAX_CHARS = 20_000;

/** 单条设置域规则正文 token 上限（token 级截断，CJK 与英文同为整词保真） */
export const CONFIGURED_RULE_CONTENT_MAX_TOKENS = 5_000;

/** 配置规则块聚合总预算（字节；always/glob/manual 块合成后的目录级护栏） */
export const CONFIGURED_RULE_BLOCKS_BUDGET_BYTES = 48 * 1024;

/** 截断单条规则正文并附按需提示（内容来自设置存储，超限按 token 级整词截断） */
function truncateConfiguredRuleContent(content: string): string {
  if (estimateTextTokens(content) <= CONFIGURED_RULE_CONTENT_MAX_TOKENS) {
    return content;
  }
  const truncatedBody = truncateToTokens(content, CONFIGURED_RULE_CONTENT_MAX_TOKENS);
  return `${truncatedBody}\n…（规则正文截断；可在设置中精简本条规则，或改用 read_file 读取外部文件全文）`;
}

/**
 * 配置规则块聚合预算（always/glob/manual 块合成后的总量护栏）：
 * 按序保留块，累计字节超预算后丢弃剩余块并附提示（首块恒保留）。
 * @param blocks 渲染后的规则块（每块含 `#### Rule:` 头与正文）
 * @param budgetBytes 聚合预算（缺省 48KB）
 */
export function enforceConfiguredRuleBlocksBudget(
  blocks: string[],
  budgetBytes = CONFIGURED_RULE_BLOCKS_BUDGET_BYTES,
): { blocks: string[]; degradations: string[] } {
  if (blocks.length === 0) {
    return { blocks: [], degradations: [] };
  }
  const { accepted, demoted, degradations } = pickByRuleBuckets({
    items: blocks,
    // info 设置域规则块真实来源类目
    kind: 'rule',
    budgetBytes,
    sourceOf: (_block, index) => String(index),
    tokensOf: (block) => Math.ceil(Buffer.byteLength(block, 'utf8') / 4),
  });
  if (demoted.length > 0) {
    accepted.push(
      `…（设置规则总预算 ${Math.round(budgetBytes / 1024)}KB 已超，省略 ${demoted.length} 条规则块；请在设置中启停规则或精简内容）`,
    );
  }
  return { blocks: accepted, degradations };
}

/** always 规则块渲染（仅 enabled+always） */
export function renderAlwaysRuleBlocks(rules: AgentConfiguredRule[]): string[] {
  return rules
    .filter((r) => r.enabled && r.scope === 'always')
    .map(
      (r) => `#### Rule: ${ruleNameWithOrigin(r.name, r.origin)}\n${r.content}`,
    );
}

/**
 * 全量启用配置规则块渲染（继承主能力子代理：always/glob/manual 全部 scope 全文注入）。
 * 与 renderAlwaysRuleBlocks 共用同一规则头格式，调用方负责聚合预算裁剪。
 */
export function renderAllConfiguredRuleBlocks(rules: AgentConfiguredRule[]): string[] {
  return rules
    .filter((r) => r.enabled)
    .map((r) => `#### Rule: ${ruleNameWithOrigin(r.name, r.origin)}\n${r.content}`);
}

/** 配置规则 glob 命中筛取（atPaths 任一路径命中模式即命中；供渲染与清单互斥共用） */
export function matchConfiguredGlobRules(
  rules: AgentConfiguredRule[],
  atPaths: string[],
): AgentConfiguredRule[] {
  if (atPaths.length === 0) {
    return [];
  }
  return rules.filter(
    (r) =>
      r.enabled &&
      r.scope === 'glob' &&
      r.globPattern?.trim() &&
      atPaths.some((p) => pathMatchesGlobCore(p, r.globPattern ?? '')),
  );
}

/** glob 规则块渲染（atPaths 任一路径命中模式即注入） */
export function renderGlobMatchedRuleBlocks(
  rules: AgentConfiguredRule[],
  atPaths: string[],
): string[] {
  return matchConfiguredGlobRules(rules, atPaths).map(
    (r) =>
      `#### Rule（路径匹配）: ${ruleNameWithOrigin(r.name, r.origin)}\n${r.content}`,
  );
}

/**
 * 可读资源根规范化收集：resolve 绝对化 + win32 正斜杠 + 大小写不敏感去重
 */
export function collectPrepReadableRoots(
  dirs: Array<string | undefined>,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const dir of dirs) {
    const raw = dir?.trim();
    if (!raw) {
      continue;
    }
    const resolved = path.resolve(raw);
    const normalized =
      process.platform === 'win32' ? resolved.replace(/\\/g, '/') : resolved;
    const key =
      process.platform === 'win32' ? normalized.toLowerCase() : normalized;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push(normalized);
  }
  return out;
}
