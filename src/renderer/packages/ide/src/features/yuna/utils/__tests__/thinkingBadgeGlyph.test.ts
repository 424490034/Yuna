// 思考档位徽标字形解析：auto 双图标（自动 + 已解析）与各档位字形
import {
  THINKING_BADGE_AUTO_GLYPH,
  THINKING_BADGE_RESOLVED_GLYPHS,
  STANDARD_THINKING_EFFORTS,
  resolveAutoThinkingLevel,
  resolveThinkingAutoBadge,
} from '../../../../../../agent-chat/src/utils/thinkingBadgeGlyph';

describe('thinkingBadgeGlyph', () => {
  it('字形常量与紧凑单字符预设一致', () => {
    expect(THINKING_BADGE_AUTO_GLYPH).toBe('⟳');
    expect(THINKING_BADGE_RESOLVED_GLYPHS.off).toBe('⦸');
    expect(THINKING_BADGE_RESOLVED_GLYPHS.low).toBe('◔');
    expect(THINKING_BADGE_RESOLVED_GLYPHS.medium).toBe('◑');
    expect(THINKING_BADGE_RESOLVED_GLYPHS.high).toBe('◒');
    expect(THINKING_BADGE_RESOLVED_GLYPHS.max).toBe('◉');
    expect(THINKING_BADGE_RESOLVED_GLYPHS.persistent).toBe('∞');
  });

  it('auto 已解析等级：无支持集缺省 high，按模型支持集向下取档', () => {
    expect(resolveAutoThinkingLevel()).toBe('high');
    expect(resolveAutoThinkingLevel([])).toBe('high');
    expect(resolveAutoThinkingLevel(['low', 'medium', 'high'])).toBe('high');
    expect(resolveAutoThinkingLevel(['low', 'medium'])).toBe('medium');
    expect(resolveAutoThinkingLevel(['low'])).toBe('low');
    // 支持集不含低/中/高三档时回退 high（与分类器缺省档一致）
    expect(resolveAutoThinkingLevel(['max', 'persistent'])).toBe('high');
  });

  it('auto 双图标：自动字形与已解析档位字形可区分', () => {
    const display = resolveThinkingAutoBadge();
    expect(display.autoGlyph).toBe('⟳');
    expect(display.resolvedLevel).toBe('high');
    expect(display.resolvedGlyph).toBe('◒');
    // 两个字形不同，防「自动 + 等级」视觉粘连
    expect(display.autoGlyph).not.toBe(display.resolvedGlyph);

    const withSet = resolveThinkingAutoBadge(['low', 'medium']);
    expect(withSet.resolvedLevel).toBe('medium');
    expect(withSet.resolvedGlyph).toBe('◑');
  });

  it('auto 档按应用标准深度档位推导：取不超过 high 的最高标准档', () => {
    // 标准深度档位内不复用 auto 与 persistent，结果为 high（与默认档一致）
    expect(STANDARD_THINKING_EFFORTS).not.toContain('auto');
    expect(STANDARD_THINKING_EFFORTS).not.toContain('persistent');
    expect(resolveThinkingAutoBadge(STANDARD_THINKING_EFFORTS).resolvedLevel).toBe('high');
    expect(resolveThinkingAutoBadge(STANDARD_THINKING_EFFORTS).resolvedGlyph).toBe('◒');
  });
});
