/** Claude 转录文本识别：`!` 命令片段与注入上下文标签 */

import {
  claudeBashModePart,
  claudeUserText,
  isHarnessText,
} from '../foreignSessionClaudeTextCore';

describe('Claude 转录文本识别', () => {
  it('解析 `!` 命令本体与输出', () => {
    expect(claudeBashModePart('<bash-input>ls -la</bash-input>')).toEqual({ command: 'ls -la' });
    expect(claudeBashModePart('<bash-stdout>a</bash-stdout>')).toEqual({ output: 'a' });
    // stdout 与 stderr 合并为一段输出
    expect(claudeBashModePart('<bash-stdout>a</bash-stdout><bash-stderr>b</bash-stderr>')).toEqual({
      output: 'a\nb',
    });
    expect(claudeBashModePart('普通文本')).toBeUndefined();
  });

  it('识别纯注入上下文标签', () => {
    expect(isHarnessText('<system-reminder>提醒</system-reminder>')).toBe(true);
    expect(isHarnessText('<system-reminder>提醒</system-reminder>\n<task-notification>好</task-notification>')).toBe(true);
    expect(isHarnessText('用户引用了 <system-reminder> 标签')).toBe(false);
    expect(isHarnessText('')).toBe(false);
  });

  it('注入上下文不展示为提问，带参斜杠命令还原为键入文本', () => {
    expect(claudeUserText('真人提问')).toBe('真人提问');
    expect(claudeUserText('<system-reminder>提醒</system-reminder>')).toBeUndefined();
    expect(
      claudeUserText('<command-name>/model</command-name><command-args>fast</command-args>'),
    ).toBe('/model fast');
    // 无参数的斜杠命令不展示
    expect(claudeUserText('<command-name>/clear</command-name>')).toBeUndefined();
  });
});
