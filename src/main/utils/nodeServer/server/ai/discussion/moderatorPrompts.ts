// info 主持人模式提示词与解析：专家发言 systemPrompt、Rail 提取提示词与宽松 JSON 解析
import type { DiscussionDepth, DiscussionRail } from '../../../../../../shared/ide/discussionSettings';
import type { BuiltinTeamExpertSummary } from '../../../../aiRuntime/ide/team/builtinTeamCatalog';

/** 讨论深度口语要求 */
const DEPTH_HINT: Record<DiscussionDepth, string> = {
  1: '每轮发言不超过 3 句，只给最关键的判断与结论。',
  2: '每轮发言控制在 6 句内，先结论后简要理由。',
  3: '发言可充分展开，但需分点清晰、避免空话。',
};

/**
 * 构建专家发言 systemPrompt（角色身份 + 工具使用 + 口语深度约束）
 * @param expert 内置专家条目
 * @param depth 讨论深度
 */
export function buildExpertSpeechPrompt(expert: BuiltinTeamExpertSummary, depth: DiscussionDepth): string {
  const summary = (expert.summary ?? '').trim();
  return [
    `你是多人语音讨论中的「${expert.name}」（${expert.roleType}）。${summary}`,
    '讨论以语音方式进行：回答要口语化、可直接朗读，避免 markdown 符号与列表符号。',
    '需要事实核查或检索最新信息时主动使用工具，不要凭空编造。',
    DEPTH_HINT[depth],
    '你是被主持人点名的专家，直接就当前问题发言，不要复述主持人职责。',
  ].join('\n');
}

/** Rail 提取系统提示词（每轮讨论结束后一次，汇总轮内产出更新 Rail 字段） */
export function buildRailExtractPrompt(): string {
  return [
    '你是多人语音讨论的记录员。根据近期讨论内容，更新讨论 Rail 的五个字段：',
    '- focus：当前工作焦点',
    '- rootQuestion：根问题（一句话；仍不明确时为"未锁定"）',
    '- you：用户已明确的决定、否定项、非目标或评价标准（无则留空）',
    '- understanding：当前理解（候选方案与依据）',
    '- advice：建议与下一步',
    '只输出一个 JSON 对象，不要输出其他内容：',
    '{"focus":"","rootQuestion":"","you":"","understanding":"","advice":""}',
  ].join('\n');
}

/** 宽松 JSON 提取（剥离代码围栏，取首个平衡大括号段） */
export function parseRailExtraction(raw: string): Partial<DiscussionRail> | null {
  const cleaned = raw.replace(/```(?:json)?/g, '');
  const start = cleaned.indexOf('{');
  if (start < 0) {
    return null;
  }
  let depth = 0;
  for (let i = start; i < cleaned.length; i += 1) {
    if (cleaned[i] === '{') {
      depth += 1;
    } else if (cleaned[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          const parsed = JSON.parse(cleaned.slice(start, i + 1)) as Record<string, unknown>;
          // info 至少一个合法字符串字段才视为有效提取
          // info Rail 可提取字段（persisted 为落盘状态，不属于 LLM 提取范围）
          type RailTextField = Pick<DiscussionRail, 'focus' | 'rootQuestion' | 'you' | 'understanding' | 'advice'>;
          const keys: (keyof RailTextField)[] = ['focus', 'rootQuestion', 'you', 'understanding', 'advice'];
          const picked: Partial<RailTextField> = {};
          let hasValue = false;
          for (const key of keys) {
            const value = parsed[key];
            if (typeof value === 'string') {
              picked[key] = value;
              hasValue = true;
            }
          }
          return hasValue ? picked : null;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}
