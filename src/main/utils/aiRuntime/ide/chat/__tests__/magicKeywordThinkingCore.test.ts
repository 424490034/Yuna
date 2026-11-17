/**
 * 魔法关键词与思考档位联动核心测试（只降不升 / auto 不分类 / 关闭保持关闭）
 */
import {
  CHILLAX_MAGIC_KEYWORD,
  resolveMagicKeywordThinkingLevel,
} from '../magicKeywordThinkingCore';
import type { IdeThinkingLevel } from '../thinkingProviderOptionsCore';

/** 解析一次关键词命中的思考档位 */
function resolve(level: IdeThinkingLevel, keywords: string[]) {
  return resolveMagicKeywordThinkingLevel({ level, keywords });
}

describe('resolveMagicKeywordThinkingLevel', () => {
  it('chillax 把 auto 固定到最低档（跳过后续分类）', () => {
    expect(resolve('auto', [CHILLAX_MAGIC_KEYWORD])).toEqual({
      level: 'low',
      chillaxApplied: true,
    });
  });

  it('已有档位只降不升：medium/high/max 一律降到 low', () => {
    expect(resolve('medium', ['chillax']).level).toBe('low');
    expect(resolve('high', ['chillax']).level).toBe('low');
    expect(resolve('max', ['chillax']).level).toBe('low');
  });

  it('最低档与关闭档保持不变（不因关键词升档）', () => {
    expect(resolve('low', ['chillax'])).toEqual({ level: 'low', chillaxApplied: true });
    expect(resolve('off', ['chillax'])).toEqual({ level: 'off', chillaxApplied: true });
  });

  it('未命中 chillax 时档位原样返回且不标记应用', () => {
    expect(resolve('auto', [])).toEqual({ level: 'auto', chillaxApplied: false });
    expect(resolve('high', ['ultrathink', 'orchestrate'])).toEqual({
      level: 'high',
      chillaxApplied: false,
    });
  });

  it('chillax 与其他关键词并存时仍只降低档位', () => {
    expect(resolve('high', ['ultrathink', 'chillax', 'orchestrate'])).toEqual({
      level: 'low',
      chillaxApplied: true,
    });
  });
});
