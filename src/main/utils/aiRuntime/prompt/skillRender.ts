/**
 * skillRender — 技能触发解析与提示词渲染。
 *
 * 触发解析：/skill:<name> 开头式与嵌式（嵌式受 token 门控，前后文合并为 args）。
 * 渲染通道：user 触发走 user-invocation 模板（声明触发来源 + 全文 + 技能目录
 * 相对路径解析指引）；autoload 走 autoload 模板（仅正文 + 文件路径，不声明用户触发）。
 * 模板资产位于 templates/skills/*.md，模块初始化时读取并以内联逐字副本兜底。
 */
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { parseMarkdownFrontmatter } from '../ide/chat/markdownFrontmatterCore';
import { allowsSkillTokens, SKILL_TOKEN_RE } from './skillTokens';

/** user-invocation 模板内联逐字副本（模板文件缺失时兜底，测试保证两者一致） */
const USER_INVOCATION_TEMPLATE_INLINE = [
  '[IMPORTANT: User invoked the "{{name}}" skill; follow its instructions. Full skill below.]',
  '',
  '{{body}}',
  '',
  '---',
  '',
  '[Skill directory: {{baseDir}}]',
  'Resolve relative paths in this skill (e.g. `scripts/foo.js`, `templates/config.yaml`) against this absolute directory; read referenced assets and templates; run scripts with the terminal tool when skill instructions call for it.',
  '{{#if userArgs}}',
  'User: {{userArgs}}',
  '{{/if}}',
  '',
].join('\n');

/** autoload 模板内联逐字副本（模板文件缺失时兜底，测试保证两者一致） */
const AUTOLOAD_TEMPLATE_INLINE = ['{{body}}', '', '---', '', 'Skill: {{filePath}}', '{{#if userArgs}}', 'User: {{userArgs}}', '{{/if}}', ''].join('\n');

/** 从模板目录读取文本；缺失或读取失败回退内联逐字副本 */
function loadTemplate(fileName: string, inline: string): string {
  try {
    return readFileSync(path.join(__dirname, 'templates', 'skills', fileName), 'utf8');
  } catch {
    return inline;
  }
}

/** user-invocation 模板文本 */
const USER_INVOCATION_TEMPLATE = loadTemplate('user-invocation.md', USER_INVOCATION_TEMPLATE_INLINE);
/** autoload 模板文本 */
const AUTOLOAD_TEMPLATE = loadTemplate('autoload.md', AUTOLOAD_TEMPLATE_INLINE);

/**
 * 渲染模板（Handlebars standalone 块语义子集）：
 * `{{#if key}}...{{/if}}` 独占一行时整行剥离（standalone），条件为真保留段体、
 * 为假移除；随后的 {{key}} 占位统一替换。
 */
function renderTemplate(template: string, vars: Record<string, string | undefined>): string {
  const withBlocks = template.replace(
    /(^|\n)[ \t]*\{\{#if (\w+)\}\}[ \t]*\n([\s\S]*?)[ \t]*\n?[ \t]*\{\{\/if\}\}[ \t]*(?=\n|$)/g,
    (_full, lead: string, key: string, body: string) => (vars[key] ? `${lead}${body}` : lead),
  );
  return withBlocks.replace(/\{\{(\w+)\}\}/g, (_full, key: string) => vars[key] ?? '');
}

/** 解析后的技能调用（name 为剥离 skill: 前缀后的技能名） */
export interface ParsedSkillInvocation {
  /** 技能名（裸名或命名空间 <ns>/<name>） */
  name: string;
  /** 用户参数（token 之外的正文；嵌式时为前后文合并） */
  args: string;
  /** 用户提交的原文（trim 后，token 保持原位；驱动转写版面） */
  prompt: string;
}

/**
 * 解析用户草稿中的 /skill:<name> 调用。
 * 无 token 返回 undefined。开头式（/skill:foo bar baz）→ name=foo、args=bar baz；
 * 嵌式（fix /skill:foo focus）→ name=foo、args=前后文合并（受 allowsSkillTokens 门控）。
 * @param text 用户草稿
 */
export function parseSkillInvocation(text: string): ParsedSkillInvocation | undefined {
  const trimmedStart = text.trimStart();
  const prompt = trimmedStart.trimEnd();
  if (trimmedStart.startsWith('/skill:')) {
    const spaceIndex = trimmedStart.search(/\s/);
    const name =
      spaceIndex === -1 ? trimmedStart.slice('/skill:'.length) : trimmedStart.slice('/skill:'.length, spaceIndex);
    if (!name) return undefined;
    const args = spaceIndex === -1 ? '' : trimmedStart.slice(spaceIndex + 1).trim();
    return { name, args, prompt };
  }
  if (!allowsSkillTokens(trimmedStart)) return undefined;
  SKILL_TOKEN_RE.lastIndex = 0;
  const match = SKILL_TOKEN_RE.exec(text);
  if (!match) return undefined;
  const tokenStart = match.index + (match[1]?.length ?? 0);
  const tokenEnd = match.index + match[0].length;
  const name = match[2] ?? '';
  const before = text.slice(0, tokenStart).trimEnd();
  const after = text.slice(tokenEnd).trimStart();
  const args = [before, after]
    .filter((part) => part.length > 0)
    .join(' ')
    .trim();
  return { name, args, prompt };
}

/** 技能调用类型：user = 用户触发；autoload = 自动装载 */
export type SkillInvocationKind = 'user' | 'autoload';

/** 触发输入（args 喂模板，prompt 仅驱动转写） */
export interface SkillPromptInput {
  /** 用户参数 */
  args: string;
  /** 用户原文（可缺省） */
  prompt?: string;
}

/** 渲染细节（转写与观测用） */
export interface SkillPromptDetails {
  /** 技能名 */
  name: string;
  /** SKILL.md 路径 */
  path: string;
  /** 用户参数（空省略） */
  args?: string;
  /** 用户原文 */
  prompt?: string;
  /** 正文行数 */
  lineCount: number;
}

/** 渲染产物 */
export interface BuiltSkillPromptMessage {
  /** 渲染后的消息文本 */
  message: string;
  /** 渲染细节 */
  details: SkillPromptDetails;
}

/** 渲染目标的技能最小面 */
export type RenderableSkill = Pick<SkillLike, 'name' | 'filePath' | 'baseDir'>;

/** Skill 结构最小面（避免与 skills.ts 循环依赖） */
interface SkillLike {
  /** 技能名 */
  name: string;
  /** SKILL.md 路径 */
  filePath: string;
  /** 技能基目录 */
  baseDir: string;
}

/**
 * 读取技能指令正文（frontmatter 剥离、trim；解析异常不静默修复）。
 * @param skill 技能（读 filePath）
 */
export async function loadSkillPromptBody(skill: Pick<SkillLike, 'filePath'>): Promise<string> {
  const { readFile } = await import('node:fs/promises');
  const content = await readFile(skill.filePath, 'utf8');
  return parseMarkdownFrontmatter(content).body.trim();
}

/** 已装载的指令正文与所属技能 */
export interface LoadedSkillPrompt {
  /** 实际读取的技能（承载 name/filePath/baseDir） */
  skill: RenderableSkill;
  /** 指令正文 */
  body: string;
}

/**
 * 读取技能指令正文（项目首版界定：不移植 stale 重发现链路，
 * 文件缺失按读取错误原样上抛）。
 * @param skill 技能
 */
export async function loadSkillPrompt(skill: RenderableSkill): Promise<LoadedSkillPrompt> {
  return { skill, body: await loadSkillPromptBody(skill) };
}

/**
 * 以静态模板渲染已装载技能（user 参数替换进模板）。
 * @param skill 技能（name/filePath/baseDir）
 * @param input 触发输入
 * @param body 指令正文
 * @param invocation 渲染通道（缺省 user）
 */
export function renderSkillPromptMessage(
  skill: RenderableSkill,
  input: SkillPromptInput,
  body: string,
  invocation: SkillInvocationKind = 'user',
): BuiltSkillPromptMessage {
  const trimmedArgs = input.args.trim();
  let message: string;
  if (invocation === 'user') {
    // info 用户触发：声明触发来源并暴露技能目录，模型据此解析技能内相对路径
    message = renderTemplate(USER_INVOCATION_TEMPLATE, {
      name: skill.name,
      body,
      baseDir: skill.baseDir,
      userArgs: trimmedArgs || undefined,
    }).trim();
  } else {
    // info 自动装载：隐藏的非用户上下文，不得声称由用户触发（保持最小溯源格式）
    message = renderTemplate(AUTOLOAD_TEMPLATE, {
      body,
      filePath: skill.filePath,
      userArgs: trimmedArgs || undefined,
    }).trim();
  }
  return {
    message,
    details: {
      name: skill.name,
      path: skill.filePath,
      ...(trimmedArgs ? { args: trimmedArgs } : {}),
      ...(input.prompt !== undefined ? { prompt: input.prompt } : {}),
      lineCount: body ? body.split('\n').length : 0,
    },
  };
}

/**
 * 装载并渲染技能提示词（loadSkillPrompt + render 一体入口）。
 * @param skill 技能
 * @param input 触发输入
 * @param invocation 渲染通道（缺省 user）
 */
export async function buildSkillPromptMessage(
  skill: RenderableSkill,
  input: SkillPromptInput,
  invocation: SkillInvocationKind = 'user',
): Promise<BuiltSkillPromptMessage> {
  const loaded = await loadSkillPrompt(skill);
  return renderSkillPromptMessage(loaded.skill, input, loaded.body, invocation);
}

/**
 * 渲染技能契约索引（系统提示词技能段同款形态）：
 * 空集返回 null 不注入；非空渲染 MUST read 指令 + <skills> 一行一条。
 * @param skills 技能清单（读 name/description）
 */
export function renderSkillsContractIndex(
  skills: ReadonlyArray<{ name: string; description: string }>,
): string | null {
  if (skills.length === 0) {
    return null;
  }
  const lines = skills.map((skill) => `- ${skill.name}: ${skill.description}`);
  return ['Matching skill → MUST read skill://<name> first.', '<skills>', ...lines, '</skills>'].join('\n');
}
