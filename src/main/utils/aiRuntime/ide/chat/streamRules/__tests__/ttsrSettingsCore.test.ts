/**
 * 流中规则设置解析单测
 *
 * 覆盖：默认关闭、设置快照解析、环境变量覆盖、非法配置降级、
 * 白名单与缓冲参数归一、异常规则条目跳过。
 */
import {
  TTSR_STREAM_DEFAULT_HOLDBACK_CHARS,
  TTSR_STREAM_RULES_ENV,
  resolveTtsrStreamRuleConfig,
} from '../ttsrSettingsCore';

describe('流规则设置 · 默认值', () => {
  it('无配置时默认关闭', () => {
    const result = resolveTtsrStreamRuleConfig({ snapshot: {}, env: {} });
    expect(result.config.enabled).toBe(false);
    expect(result.config.rules).toEqual([]);
    expect(result.warning).toBeUndefined();
  });
});

describe('流规则设置 · 快照解析', () => {
  it('读取启用开关、规则、白名单与缓冲参数', () => {
    const result = resolveTtsrStreamRuleConfig({
      snapshot: {
        streamRules: {
          enabled: true,
          allowRules: ['no-danger'],
          holdbackChars: 32,
          maxBufferChars: 4096,
          rules: [
            {
              name: 'no-danger',
              pattern: ['DANGER', 'BANNED'],
              action: 'replace',
              replacement: 'SAFE',
              scope: ['text', 'thinking'],
              repeat: 2,
              correction: '改用安全表述',
            },
          ],
        },
      },
      env: {},
    });
    expect(result.config.enabled).toBe(true);
    expect(result.config.allowRules).toEqual(['no-danger']);
    expect(result.config.holdbackChars).toBe(32);
    expect(result.config.maxBufferChars).toBe(4096);
    expect(result.config.rules).toHaveLength(1);
    expect(result.config.rules?.[0].pattern).toEqual(['DANGER', 'BANNED']);
    expect(result.config.rules?.[0].repeat).toBe(2);
  });

  it('设置块非对象时降级关闭并给出告警', () => {
    const result = resolveTtsrStreamRuleConfig({
      snapshot: { streamRules: 'invalid' },
      env: {},
    });
    expect(result.config.enabled).toBe(false);
    expect(result.warning).toContain('streamRules');
  });

  it('异常规则条目被跳过并给出告警', () => {
    const result = resolveTtsrStreamRuleConfig({
      snapshot: {
        streamRules: {
          enabled: true,
          rules: [
            { name: '', pattern: 'X' },
            { name: 'no-pattern' },
            { name: 'good', pattern: 'DANGER' },
          ],
        },
      },
      env: {},
    });
    expect(result.config.rules?.map((rule) => rule.name)).toEqual(['good']);
    expect(result.warning).toContain('规则');
  });

  it('thinking/tool 作用域被保留，未知来源被丢弃', () => {
    const result = resolveTtsrStreamRuleConfig({
      snapshot: {
        streamRules: {
          enabled: true,
          rules: [
            { name: 'thinking', pattern: 'DANGER', scope: 'thinking' },
            { name: 'tool', pattern: 'EDIT', scope: ['tool', 'unknown'] },
          ],
        },
      },
      env: {},
    });
    expect(result.config.rules?.[0].scope).toBe('thinking');
    expect(result.config.rules?.[1].scope).toEqual(['tool']);
  });

  it('结构模式与判官问题无需正则也能解析', () => {
    const result = resolveTtsrStreamRuleConfig({
      snapshot: {
        streamRules: {
          enabled: true,
          rules: [
            { name: 'ast', astCondition: 'console.log($A)', scope: 'tool' },
            { name: 'judge', question: '是否包含危险操作？' },
          ],
        },
      },
      env: {},
    });
    expect(result.config.rules?.map((rule) => rule.name)).toEqual(['ast', 'judge']);
    expect(result.config.rules?.[0].astCondition).toBe('console.log($A)');
    expect(result.config.rules?.[1].question).toContain('危险');
  });

  it('缓冲参数越界时归一', () => {
    const result = resolveTtsrStreamRuleConfig({
      snapshot: {
        streamRules: {
          enabled: true,
          holdbackChars: -10,
          maxBufferChars: 1,
          rules: [{ name: 'good', pattern: 'X' }],
        },
      },
      env: {},
    });
    expect(result.config.holdbackChars).toBe(TTSR_STREAM_DEFAULT_HOLDBACK_CHARS);
    expect(result.config.maxBufferChars).toBeGreaterThanOrEqual(1024);
  });
});

describe('流规则设置 · 环境变量覆盖', () => {
  it('合法 JSON 覆盖设置快照', () => {
    const result = resolveTtsrStreamRuleConfig({
      snapshot: { streamRules: { enabled: false } },
      env: {
        [TTSR_STREAM_RULES_ENV]: JSON.stringify({
          enabled: true,
          rules: [{ name: 'env-rule', pattern: 'DANGER' }],
        }),
      },
    });
    expect(result.config.enabled).toBe(true);
    expect(result.config.rules?.map((rule) => rule.name)).toEqual(['env-rule']);
  });

  it('非法 JSON 降级关闭并给出告警', () => {
    const result = resolveTtsrStreamRuleConfig({
      snapshot: {},
      env: { [TTSR_STREAM_RULES_ENV]: '{bad json' },
    });
    expect(result.config.enabled).toBe(false);
    expect(result.warning).toContain('YUAN_TTSR_STREAM_RULES');
  });

  it('空环境变量不覆盖设置快照', () => {
    const result = resolveTtsrStreamRuleConfig({
      snapshot: { streamRules: { enabled: true, rules: [{ name: 'x', pattern: 'X' }] } },
      env: { [TTSR_STREAM_RULES_ENV]: '   ' },
    });
    expect(result.config.enabled).toBe(true);
    expect(result.config.rules?.map((rule) => rule.name)).toEqual(['x']);
  });
});
