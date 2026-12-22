/**
 * Reverse engineering 的技能库：每个技能一个目录，含 SKILL.md（YAML front matter: name / description + 正文方法）。
 */

// 加载技能的工具名
export const SKILL_TOOL = 'load_skill';
// 技能名格式
export const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
// 单个 SKILL.md 字节上限
export const MAX_SKILL_BYTES = 64 * 1024;
// 最多加载的技能数
export const MAX_SKILLS = 200;
// 描述截断长度
export const MAX_SKILL_DESCRIPTION = 300;

// 一个技能
export interface Skill {
  name: string;
  description: string;
  // front matter 之后的 Markdown
  body: string;
  source: 'bundled' | 'user';
}

// 技能摘要
export type SkillSummary = Pick<Skill, 'name' | 'description'>;

// 描述中的样板前缀
const BOILERPLATE_PREFIX = /^REA prompt pack:\s*/i;

// 规范化描述（单行、去前缀、截断）
export function cleanDescription(text: string): string {
  const one = text.replace(BOILERPLATE_PREFIX, '').replace(/\s+/g, ' ').trim();
  return one.length > MAX_SKILL_DESCRIPTION
    ? `${one.slice(0, MAX_SKILL_DESCRIPTION - 1).trimEnd()}…`
    : one;
}

// 去掉值两侧引号
function unquote(v: string): string {
  const t = v.trim();
  return t.length >= 2 && (t[0] === '"' || t[0] === "'") && t.endsWith(t[0]) ? t.slice(1, -1) : t;
}

// 解析 SKILL.md；失败返回 error
export function parseSkillFile(
  text: string,
): { skill: Omit<Skill, 'source'> } | { error: string } {
  const t = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!/^---[ \t]*\n/.test(t)) return { error: 'no front matter (the file must start with ---)' };
  const lines = t.slice(t.indexOf('\n') + 1).split('\n');
  const end = lines.findIndex((l) => /^---[ \t]*$/.test(l));
  if (end < 0) return { error: 'the front matter is not closed with ---' };
  const values = new Map<string, string>();
  let key = '';
  for (const line of lines.slice(0, end)) {
    const m = /^([A-Za-z][\w-]*)[ \t]*:(.*)$/.exec(line);
    if (m) {
      key = m[1].toLowerCase();
      values.set(key, /^\s*[>|][+-]?\s*$/.test(m[2]) ? '' : unquote(m[2]));
    } else if (key && /^[ \t]+\S/.test(line)) {
      values.set(key, `${values.get(key) ?? ''} ${line.trim()}`);
    }
  }
  const name = (values.get('name') ?? '').trim();
  if (!SKILL_NAME.test(name)) {
    return { error: `the name "${name.slice(0, 80)}" is not valid (lower-case letters, digits and hyphens, at most 64 characters)` };
  }
  const description = cleanDescription(values.get('description') ?? '');
  if (!description) return { error: 'no description' };
  return {
    skill: {
      name,
      description,
      body: lines.slice(end + 1).join('\n').replace(/^\n+/, '').trimEnd(),
    },
  };
}

// 按名字合并技能（后者覆盖前者），按名字排序
export function mergeSkills(...lists: Skill[][]): Skill[] {
  const byName = new Map<string, Skill>();
  for (const list of lists) for (const s of list) byName.set(s.name, s);
  return [...byName.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

// RE 系统提示里的技能段（没有技能时为空）
export function skillsPromptSection(skills: SkillSummary[]): string {
  if (skills.length === 0) return '';
  return `Skills
You have skills: written methods for kinds of reverse-engineering work, with ready-made prompt templates. Available skills:
${skills.map((s) => `- ${s.name}: ${s.description}`).join('\n')}

How to use them:
- When the task matches a skill, call ${SKILL_TOOL} with its name before you start. Load only the skills you need, usually one.
- Follow the method it gives. Its prompt templates were written for a person directing an agent: adapt each one to your current target and fill in every <placeholder> yourself from what you find.
- The skills' rules about authorization and about static analysis first still apply. They do not replace the rules above.`;
}

// 给系统提示加上技能段（段为空时原样返回）
export function withSkillsSection(prompt: string, section: string): string {
  return section.trim() ? `${prompt}\n\n${section.trim()}` : prompt;
}

// 找不到技能时给模型的回答
export function unknownSkillText(asked: unknown, names: string[]): string {
  const shown = names.slice(0, 80).join(', ');
  const more = names.length > 80 ? `, and ${names.length - 80} more` : '';
  const what =
    typeof asked === 'string' && asked.trim()
      ? `There is no skill "${asked.trim().slice(0, 80)}".`
      : 'A skill name is required.';
  return names.length > 0
    ? `${what} Available skills: ${shown}${more}.`
    : `${what} No skills are available.`;
}
