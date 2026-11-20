/**
 * 技能类型面：Skill 规范形状、managed（托管）技能原语与警告结构。
 * 发现、碰撞、过滤与渲染各层共享此类型面。
 */
import type { SourceMeta } from './ruleTypes';

/** 技能条目规范形状 */
export interface Skill {
  /** 最终名（碰撞解决后；命名空间化形态为 <ns>/<name>） */
  name: string;
  /** 描述（索引展示用） */
  description: string;
  /** SKILL.md 绝对路径 */
  filePath: string;
  /** 技能基目录（SKILL.md 所在目录；skill:// 子资源寻址根） */
  baseDir: string;
  /** 来源标签（provider:level 形态，如 native:user / bundled:project） */
  source: string;
  /**
   * true 时不进系统提示词索引，但仍可经 skill://<name> 寻址
   * （frontmatter hide 或 disableModelInvocation 任一命中）。
   */
  hide?: boolean;
  /** 插件技能包裹根（skill:// 资源访问必须 realpath 落在该根内） */
  containRoot?: string;
  /**
   * 触发时渲染通道扩展标记：true 的技能触发时正文随本轮 user 消息注入
   * （frontmatter inline_body: true；与 hide 语义正交——hide 管是否进索引）。
   */
  inlineBody?: boolean;
  /** 来源元数据 */
  _source?: SourceMeta;
}

/** 技能装载警告（路径 + 文案） */
export interface SkillWarning {
  /** 相关技能文件路径（目录级警告为扫描根） */
  skillPath: string;
  /** 警告文案 */
  message: string;
}

/** 技能装载结果 */
export interface LoadSkillsResult {
  /** 装载成功的技能（确定性排序） */
  skills: Skill[];
  /** 装载与碰撞警告 */
  warnings: SkillWarning[];
}

/** 托管（auto-learn）技能 provider id：发现无条件、入场最末 */
export const MANAGED_SKILLS_PROVIDER_ID = 'managed';

/** 托管技能名白名单（小写字母/数字/连字符，1-64 位，字母或数字开头） */
const MANAGED_SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/**
 * 判定名称是否为安全的托管技能名（精确的落盘白名单形态）。
 * 磁盘上的托管 SKILL.md 若携带非白名单 frontmatter 名（如手工放置），
 * 不得未转义渲染进系统提示词。
 * @param name 待判定名称
 */
export function isValidManagedSkillName(name: string): boolean {
  return MANAGED_SKILL_NAME_RE.test(name);
}

/**
 * 中和托管技能的机器生成描述，使其无法逃逸系统提示词索引列表：
 * 剥控制/格式字符、尖括号与围栏标记，折叠为单行。
 * @param raw 原始描述
 */
export function sanitizeManagedDescription(raw: string): string {
  return raw
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/[<>`]/g, '')
    .replace(/~{2,}/g, '~')
    .replace(/\s+/g, ' ')
    .trim();
}
