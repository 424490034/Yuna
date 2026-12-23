/**
 * 思考档位徽标字形解析（纯函数，无 IO）：
 * auto 档展示「自动待定字形 + 已解析等级字形」两枚独立 glyph，其余档位展示单档位文案。
 * 紧凑单字符字形与终端的 unicode 预设保持一致，明暗主题共用。
 */
import type { ThinkingLevel } from '../types/ipcTypes';

/** auto 待定字形（自动档未解析出具体等级的通用标记） */
export const THINKING_BADGE_AUTO_GLYPH = '⟳';

/** 各档位字形（off / 标准深度 / 持久思考档） */
export const THINKING_BADGE_RESOLVED_GLYPHS = {
  off: '⦸',
  low: '◔',
  medium: '◑',
  high: '◒',
  max: '◉',
  persistent: '∞',
} as const;

/** 可作为字形展示的档位（不含 auto） */
export type ThinkingResolvedLevel = keyof typeof THINKING_BADGE_RESOLVED_GLYPHS;

/** auto 分类器可解析出的等级（低/中/高，不含 off/max/persistent） */
export type AutoResolvedLevel = 'low' | 'medium' | 'high';

/** auto 双图标展示模型 */
export interface ThinkingAutoBadgeDisplay {
  /** 自动待定字形 */
  autoGlyph: string;
  /** 已解析等级 */
  resolvedLevel: AutoResolvedLevel;
  /** 已解析等级对应字形 */
  resolvedGlyph: string;
}

/** auto 分类候选等级（规范顺序，供向下取档） */
const AUTO_RESOLVED_ORDER: readonly AutoResolvedLevel[] = ['low', 'medium', 'high'];

/** 应用标准深度档位（不含 auto 与 persistent）：auto 档在此集合内向下取档 */
export const STANDARD_THINKING_EFFORTS = ['low', 'medium', 'high', 'max'] as const;

/**
 * 解析 auto 档的已解析等级：在模型支持集内取不超过 high 的最高标准档；
 * 无支持集（或支持集缺低/中/高）时回退 high，与主进程分类缺省档一致。
 *
 * @param supportedStandardEfforts 模型支持的标准深度档位（可选）
 * @returns 已解析等级
 */
export function resolveAutoThinkingLevel(
  supportedStandardEfforts?: readonly string[],
): AutoResolvedLevel {
  if (!supportedStandardEfforts || supportedStandardEfforts.length === 0) {
    return 'high';
  }
  const pool = AUTO_RESOLVED_ORDER.filter((level) => supportedStandardEfforts.includes(level));
  if (pool.length === 0) {
    return 'high';
  }
  return pool[pool.length - 1] ?? 'high';
}

/**
 * 构建 auto 档的双图标展示模型（自动字形 + 已解析等级字形）。
 *
 * @param supportedStandardEfforts 模型支持的标准深度档位（可选）
 * @returns auto 双图标展示模型
 */
export function resolveThinkingAutoBadge(
  supportedStandardEfforts?: readonly string[],
): ThinkingAutoBadgeDisplay {
  const resolvedLevel = resolveAutoThinkingLevel(supportedStandardEfforts);
  return {
    autoGlyph: THINKING_BADGE_AUTO_GLYPH,
    resolvedLevel,
    resolvedGlyph: THINKING_BADGE_RESOLVED_GLYPHS[resolvedLevel],
  };
}

/**
 * 判断档位是否为 auto（需渲染双图标）。
 *
 * @param level 思考档位
 * @returns 是否为 auto
 */
export function isAutoThinkingLevel(level: ThinkingLevel): boolean {
  return level === 'auto';
}
