/** @jest-environment node */

import {
  BROWSER_PRELUDE,
  applyEvalPreludeMentions,
  collectMentionedEvalPreludes,
  createEvalPreludeSessionOverrides,
  evalPreludeMentionUrl,
  isEvalPreludeEnabled,
  mentionedEvalPrelude,
  resolveEnabledPreludeNames,
  switchEvalPrelude,
} from '../evalMentionablePreludesCore';

describe('eval 可提及 prelude', () => {
  it('生成并反查 help://eval/<name> 提及 URL', () => {
    expect(evalPreludeMentionUrl('browser')).toBe('help://eval/browser');
    expect(mentionedEvalPrelude(' help://eval/browser ')).toBe(BROWSER_PRELUDE);
    expect(mentionedEvalPrelude('help://eval/unknown')).toBeUndefined();
  });

  it('从文本收集命中提及，忽略更长名字且不重复', () => {
    const text =
      '请用 help://eval/browser 打开网页；' +
      'help://eval/browser 再次提及，help://eval/browserX 不算。';
    expect(collectMentionedEvalPreludes(text).map((p) => p.name)).toEqual(['browser']);
    expect(collectMentionedEvalPreludes('无提及文本')).toEqual([]);
  });

  it('会话覆盖仅内存态，可读可清', () => {
    const overrides = createEvalPreludeSessionOverrides();
    expect(overrides.isEnabled('browser')).toBe(false);
    overrides.set('browser', true);
    expect(overrides.isEnabled('browser')).toBe(true);
    expect(overrides.snapshot()).toEqual({ browser: true });
    expect(overrides.enabledNames(['browser', 'dsm'])).toEqual(['browser']);
    overrides.clear();
    expect(overrides.snapshot()).toEqual({});
  });

  it('切换可用 prelude 生效，不可用时回滚', () => {
    const overrides = createEvalPreludeSessionOverrides();
    expect(
      switchEvalPrelude({ overrides, name: 'browser', on: true, isAvailable: () => true }),
    ).toBe(true);
    expect(overrides.isEnabled('browser')).toBe(true);

    expect(
      switchEvalPrelude({ overrides, name: 'dsm', on: true, isAvailable: () => false }),
    ).toBe(false);
    expect(overrides.isEnabled('dsm')).toBe(false);
    expect(
      switchEvalPrelude({ overrides, name: 'browser', on: false, isAvailable: () => false }),
    ).toBe(true);
    expect(overrides.isEnabled('browser')).toBe(false);
  });

  it('应用提及返回开启与回滚集合', () => {
    const overrides = createEvalPreludeSessionOverrides();
    const result = applyEvalPreludeMentions({
      text: 'help://eval/browser help://eval/dsm',
      overrides,
      isAvailable: (name) => name === 'browser',
    });
    expect(result).toEqual({ enabled: ['browser'], rejected: [] });
    expect(overrides.snapshot()).toEqual({ browser: true });
  });

  it('可提及 prelude 缺省关闭，其余缺省开启', () => {
    const overrides = createEvalPreludeSessionOverrides();
    expect(isEvalPreludeEnabled('browser', overrides)).toBe(false);
    expect(isEvalPreludeEnabled('dsm', overrides)).toBe(true);
    overrides.set('browser', true);
    expect(isEvalPreludeEnabled('browser', overrides)).toBe(true);
  });

  it('解析最终启用名称：显式优先 / 无提及全开 / 提及仅开启可提及项', () => {
    expect(
      resolveEnabledPreludeNames({ availableNames: ['browser', 'dsm'], explicitNames: ['dsm'] }),
    ).toEqual(['dsm']);
    expect(resolveEnabledPreludeNames({ availableNames: ['browser', 'dsm'] })).toEqual([
      'browser',
      'dsm',
    ]);
    expect(
      resolveEnabledPreludeNames({
        availableNames: ['browser', 'dsm'],
        mentionText: 'help://eval/browser',
      }),
    ).toEqual(['browser', 'dsm']);
  });
});
