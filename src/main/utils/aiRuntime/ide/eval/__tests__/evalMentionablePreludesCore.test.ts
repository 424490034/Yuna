/** @jest-environment node */

import {
  BROWSER_PRELUDE,
  COMPUTER_PRELUDE,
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
    expect(evalPreludeMentionUrl('computer')).toBe('help://eval/computer');
    expect(mentionedEvalPrelude('help://eval/computer')).toBe(COMPUTER_PRELUDE);
    expect(mentionedEvalPrelude(' help://eval/browser ')).toBe(BROWSER_PRELUDE);
    expect(mentionedEvalPrelude('help://eval/unknown')).toBeUndefined();
  });

  it('从文本收集命中提及，忽略更长名字且不重复', () => {
    const text =
      '请用 help://eval/computer 截屏，再用 help://eval/browser 打开网页；' +
      'help://eval/computer 再次提及，help://eval/computerX 不算。';
    expect(collectMentionedEvalPreludes(text).map((p) => p.name)).toEqual([
      'computer',
      'browser',
    ]);
    expect(collectMentionedEvalPreludes('无提及文本')).toEqual([]);
  });

  it('会话覆盖仅内存态，可读可清', () => {
    const overrides = createEvalPreludeSessionOverrides();
    expect(overrides.isEnabled('computer')).toBe(false);
    overrides.set('computer', true);
    expect(overrides.isEnabled('computer')).toBe(true);
    expect(overrides.snapshot()).toEqual({ computer: true });
    expect(overrides.enabledNames(['computer', 'browser'])).toEqual(['computer']);
    overrides.clear();
    expect(overrides.snapshot()).toEqual({});
  });

  it('切换可用 prelude 生效，不可用时回滚', () => {
    const overrides = createEvalPreludeSessionOverrides();
    expect(
      switchEvalPrelude({ overrides, name: 'computer', on: true, isAvailable: () => true }),
    ).toBe(true);
    expect(overrides.isEnabled('computer')).toBe(true);

    expect(
      switchEvalPrelude({ overrides, name: 'browser', on: true, isAvailable: () => false }),
    ).toBe(false);
    expect(overrides.isEnabled('browser')).toBe(false);
    expect(
      switchEvalPrelude({ overrides, name: 'computer', on: false, isAvailable: () => false }),
    ).toBe(true);
    expect(overrides.isEnabled('computer')).toBe(false);
  });

  it('应用提及返回开启与回滚集合', () => {
    const overrides = createEvalPreludeSessionOverrides();
    const result = applyEvalPreludeMentions({
      text: 'help://eval/computer help://eval/browser',
      overrides,
      isAvailable: (name) => name === 'browser',
    });
    expect(result).toEqual({ enabled: ['browser'], rejected: ['computer'] });
    expect(overrides.snapshot()).toEqual({ browser: true });
  });

  it('可提及 prelude 缺省关闭，其余缺省开启', () => {
    const overrides = createEvalPreludeSessionOverrides();
    expect(isEvalPreludeEnabled('computer', overrides)).toBe(false);
    expect(isEvalPreludeEnabled('dsm', overrides)).toBe(true);
    overrides.set('computer', true);
    expect(isEvalPreludeEnabled('computer', overrides)).toBe(true);
  });

  it('解析最终启用名称：显式优先 / 无提及全开 / 提及仅开启可提及项', () => {
    expect(
      resolveEnabledPreludeNames({ availableNames: ['computer', 'dsm'], explicitNames: ['dsm'] }),
    ).toEqual(['dsm']);
    expect(resolveEnabledPreludeNames({ availableNames: ['computer', 'dsm'] })).toEqual([
      'computer',
      'dsm',
    ]);
    expect(
      resolveEnabledPreludeNames({
        availableNames: ['computer', 'browser', 'dsm'],
        mentionText: 'help://eval/browser',
      }),
    ).toEqual(['browser', 'dsm']);
  });
});
