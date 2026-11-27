/**
 * installedSkillsBridge — 已安装技能系统提示词片段桥接层。
 *
 * 注入形态（技能契约索引化）：非 inline_body 技能一行一条索引
 * （名称 + 描述 + MUST read skill://<slug> 指引），正文按需读取；
 * inline_body 技能（质量契约型，frontmatter inline_body: true）保留全文注入
 * ——正文经技能索引根按需读取无法满足其契约，随 system 进入恒定前缀。
 * 消费方：promptAssembler / prepareRuntime / AiRuntimeCore / subagentTurnSetup。
 */
import type { OpenClawSkill } from '../core/types';
import {
  buildHintKey,
  isValidHint,
  normalizeHintDescription,
  previewSkillHint,
} from '../ide/chat/skillRoutingHintCore';

/** 桥接层技能输入形状（OpenClawSkill 的宽化别名，便于测试构造） */
export type BridgeSkill = Pick<OpenClawSkill, 'slug' | 'name' | 'description' | 'systemPromptFragment' | 'enabled' | 'source' | 'checksum'> & {
  /** 触发时全文注入标记（可选透传） */
  inlineBody?: boolean;
};

/** inline_body 技能正文注入上限（与 ide 装配层单技能上限同量级） */
const INLINE_BODY_MAX_CHARS = 80_000;

/**
 * 解析索引行描述：命中路由提示用压缩结果（≤160），未命中用确定性 preview（≤100）；
 * 已不再按 200 字符硬截断。
 * @param skill 技能条目
 * @param hints 路由提示缓存（key 由 buildHintKey 生成）
 */
function resolveIndexDescription(
  skill: BridgeSkill,
  hints?: ReadonlyMap<string, string>,
): string {
  const hint = hints?.get(buildHintKey(skill.name || skill.slug, skill.description ?? ''));
  if (hint !== undefined) {
    const normalized = normalizeHintDescription(hint);
    if (isValidHint(normalized)) {
      return normalized;
    }
  }
  return previewSkillHint(skill.description ?? '');
}

/**
 * 渲染技能索引行（一行一条：名称 + 路由提示描述）。
 * @param skill 技能条目
 * @param hints 路由提示缓存（可选）
 */
function renderIndexLine(skill: BridgeSkill, hints?: ReadonlyMap<string, string>): string {
  return `- ${skill.name}: ${resolveIndexDescription(skill, hints)}`;
}

/**
 * 将已启用技能渲染为系统提示词片段。
 * 空集 / 全部禁用 / 全部无正文时返回空串（零注入）。
 * @param skills 技能全量（内嵌 enabled 判定）
 * @param hints 路由提示缓存（key → 压缩结果；缺省全部走 preview）
 * @returns 片段文本；空串表示无可注入技能
 */
export function buildSkillsIndexFragment(
  skills: readonly BridgeSkill[],
  hints?: ReadonlyMap<string, string>,
): string {
  const enabled = skills.filter((s) => s.enabled);
  if (enabled.length === 0) {
    return '';
  }
  // info inline_body 技能：正文保留全文注入（质量契约型绕过按需读取）
  const inlineBodies = enabled
    .filter((s) => s.inlineBody === true && s.systemPromptFragment.length > 0)
    .map(
      (s) => `<!-- SKILL: ${s.name} (${s.slug}) -->\n${s.systemPromptFragment.slice(0, INLINE_BODY_MAX_CHARS)}`,
    );
  // info 其余技能索引化：一行一条，正文经 skill:// 按需读取
  const indexLines = enabled
    .filter((s) => s.inlineBody !== true && s.systemPromptFragment.length > 0)
    .map((s) => renderIndexLine(s, hints));
  const sections: string[] = [];
  if (indexLines.length > 0) {
    sections.push(
      [
        // info S8 契约句与蓝本逐字等价：Matching skill → MUST read `skill://<name>` first.
        'Matching skill → MUST read `skill://<name>` first.【可用技能】（skill://<slug>/<path> 读子资源）',
        '<skills>',
        ...indexLines,
        '</skills>',
      ].join('\n'),
    );
  }
  if (inlineBodies.length > 0) {
    sections.push(inlineBodies.join('\n\n---\n\n'));
  }
  if (sections.length === 0) {
    return '';
  }
  return `\n\n${sections.join('\n\n')}`;
}
