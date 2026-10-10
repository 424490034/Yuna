/**
 * autoThinkingCore 测试 — 分类提示词构建、响应解析与档位映射
 */
import {
  buildAutoThinkingClassifierPrompt,
  parseAutoThinkingDifficulty,
  resolveAutoThinkingLevel,
  AUTO_THINKING_CLASSIFIER_SYSTEM_PROMPT,
  AUTO_THINKING_INPUT_MAX_CHARS,
  AUTO_THINKING_FALLBACK_LEVEL,
} from '../autoThinkingCore';

describe('buildAutoThinkingClassifierPrompt', () => {
  it('输入包进边界标签并附分类指令', () => {
    const prompt = buildAutoThinkingClassifierPrompt('修复登录页崩溃');
    expect(prompt).toContain('<user_request>');
    expect(prompt).toContain('修复登录页崩溃');
    expect(prompt).toContain('one word only');
  });

  it('超长输入截断至上限', () => {
    const prompt = buildAutoThinkingClassifierPrompt('x'.repeat(AUTO_THINKING_INPUT_MAX_CHARS + 5000));
    expect(prompt.length).toBeLessThan(AUTO_THINKING_INPUT_MAX_CHARS + 200);
    expect(prompt).toContain('超长部分已省略');
  });

  it('system 提示词限定单词输出且三档判据成文', () => {
    expect(AUTO_THINKING_CLASSIFIER_SYSTEM_PROMPT).toContain('low, medium, or high');
    expect(AUTO_THINKING_CLASSIFIER_SYSTEM_PROMPT).toContain('- low:');
    expect(AUTO_THINKING_CLASSIFIER_SYSTEM_PROMPT).toContain('- high:');
  });
});

describe('parseAutoThinkingDifficulty', () => {
  it('标准单词响应解析', () => {
    expect(parseAutoThinkingDifficulty('low')).toBe('low');
    expect(parseAutoThinkingDifficulty('Medium.')).toBe('medium');
    expect(parseAutoThinkingDifficulty('Answer: HIGH')).toBe('high');
  });

  it('中文响应兜底映射', () => {
    expect(parseAutoThinkingDifficulty('难度：低')).toBe('low');
    expect(parseAutoThinkingDifficulty('这个问题很复杂')).toBe('high');
  });

  it('无法解析回退 medium', () => {
    expect(parseAutoThinkingDifficulty('无法判断该请求')).toBe('medium');
    expect(parseAutoThinkingDifficulty('')).toBe('medium');
  });
});

describe('resolveAutoThinkingLevel', () => {
  it('难度直映射三档（auto 不升 max）', () => {
    expect(resolveAutoThinkingLevel('low')).toBe('low');
    expect(resolveAutoThinkingLevel('medium')).toBe('medium');
    expect(resolveAutoThinkingLevel('high')).toBe('high');
  });

  it('失败回退档位为 high（保持既有缺省行为）', () => {
    expect(AUTO_THINKING_FALLBACK_LEVEL).toBe('high');
  });
});
