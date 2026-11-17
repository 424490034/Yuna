/**
 * magicKeywordThinkingCore — 魔法关键词与思考档位联动纯核心。
 *
 * 口径：chillax 只降低思考档位，绝不升档；最低档与关闭档保持原样。
 * auto 档命中后直接落到最低档，宿主据此跳过 auto-thinking 分类，避免分类结果反向抬高。
 */
import type { IdeThinkingLevel } from './thinkingProviderOptionsCore';

/** chillax 关键词（与提示检测共用同一字面量，防两处漂移） */
export const CHILLAX_MAGIC_KEYWORD = 'chillax';

/** chillax 触发的思考档位下限（本仓最低 effort 档） */
const CHILLAX_THINKING_FLOOR: IdeThinkingLevel = 'low';

/** 关键词档位联动结果 */
export interface MagicKeywordThinkingResult {
  /** 联动后的有效思考档位 */
  level: IdeThinkingLevel;
  /** 是否命中 chillax（命中即由本层定档，宿主不再分类） */
  chillaxApplied: boolean;
}

/** 联动入参 */
export interface MagicKeywordThinkingInput {
  /** 用户配置的思考档位 */
  level: IdeThinkingLevel;
  /** detectMagicKeywords 命中的关键词列表 */
  keywords: readonly string[];
}

/**
 * 解析魔法关键词对思考档位的影响。
 *
 * @param input 当前档位与命中关键词
 * @returns 联动后档位与应用标记（未命中 chillax 时档位原样返回）
 */
export function resolveMagicKeywordThinkingLevel(
  input: MagicKeywordThinkingInput,
): MagicKeywordThinkingResult {
  if (!input.keywords.includes(CHILLAX_MAGIC_KEYWORD)) {
    return { level: input.level, chillaxApplied: false };
  }
  // info 关闭档与最低档不回抬：chillax 只降低强度
  if (input.level === 'off' || input.level === 'low') {
    return { level: input.level, chillaxApplied: true };
  }
  return { level: CHILLAX_THINKING_FLOOR, chillaxApplied: true };
}
