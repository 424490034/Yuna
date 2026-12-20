/**
 * dshCuaCopyOverrides 单测：仅覆写 cuaPermissions.allowInputBody，其余文案与语言原样保留。
 */
import { applyDshCuaLocaleOverrides } from '../dshCuaCopyOverrides';

describe('applyDshCuaLocaleOverrides', () => {
  it('覆写 cuaPermissions 的 allowInputBody 说明文案，其余键与未知语言保持官方原文', () => {
    /** 官方语言包样例 */
    const input = {
      zh: { allowInputTitle: '标题', allowInputBody: '旧中文', settingFailed: '失败' },
      en: { allowInputTitle: 'Title', allowInputBody: 'old en', settingFailed: 'failed' },
      xx: { allowInputBody: 'untouched' },
    };
    /** 覆写结果 */
    const out = applyDshCuaLocaleOverrides('cuaPermissions', input);
    expect(out).not.toBe(input);
    expect(out.zh.allowInputBody).toContain('无需再次确认');
    expect(out.zh.allowInputTitle).toBe('标题');
    expect(out.zh.settingFailed).toBe('失败');
    expect(out.en.allowInputBody).toContain('without another confirmation');
    expect(out.xx.allowInputBody).toBe('untouched');
  });

  it('其它命名空间或没有任何命中语言时原样返回入参', () => {
    /** 非目标命名空间的语言包 */
    const other = { zh: { allowInputBody: '旧中文' } };
    expect(applyDshCuaLocaleOverrides('other', other)).toBe(other);
    /** 未覆盖语言的语言包 */
    const untouched = { xx: { allowInputBody: 'old' } };
    expect(applyDshCuaLocaleOverrides('cuaPermissions', untouched)).toBe(untouched);
  });
});
