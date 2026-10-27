import { parseFeatureEnvelope } from '../featureEnvelope';

/** 断言解析失败并返回指定错误码 */
function expectError(input: unknown, error: 'invalid_feature_type' | 'invalid_context'): void {
  expect(parseFeatureEnvelope(input)).toEqual({ ok: false, error });
}

/** 构造指定长度的字符串，用于边界长度校验 */
function text(length: number): string {
  return 'a'.repeat(length);
}

/** 基础契约：缺省featureType、四类合法featureType、非法featureType */
describe('parseFeatureEnvelope 基础契约', () => {
  it('缺省featureType且无context时回落到app', () => {
    expect(parseFeatureEnvelope({})).toEqual({ ok: true, value: { featureType: 'app' } });
  });

  it('featureType为undefined时同样回落到app', () => {
    expect(parseFeatureEnvelope({ featureType: undefined })).toEqual({
      ok: true,
      value: { featureType: 'app' },
    });
  });

  it.each(['app', 'terminal', 'wallpaper', 'browser'] as const)('接受合法featureType：%s', (featureType) => {
    expect(parseFeatureEnvelope({ featureType })).toEqual({ ok: true, value: { featureType } });
  });

  it('非法featureType返回invalid_feature_type', () => {
    expectError({ featureType: 'edge' }, 'invalid_feature_type');
    expectError({ featureType: 1 }, 'invalid_feature_type');
    expectError({ featureType: null }, 'invalid_feature_type');
    expectError({ featureType: ['app'] }, 'invalid_feature_type');
  });

  it('入参非对象一律返回invalid_context', () => {
    expectError(null, 'invalid_context');
    expectError(undefined, 'invalid_context');
    expectError('app', 'invalid_context');
    expectError(42, 'invalid_context');
    expectError(true, 'invalid_context');
    expectError(['app'], 'invalid_context');
  });

  it('非普通对象（Date/类实例）一律返回invalid_context', () => {
    expectError(new Date(), 'invalid_context');
    expectError(new (class {})(), 'invalid_context');
  });

  it('解析过程不抛出异常（异常取值器走失败分支）', () => {
    const hostile = {
      /** 故意在读取时抛错的取值器 */
      get featureType(): string {
        throw new Error('boom');
      },
    };
    expectError(hostile, 'invalid_context');
  });
});

/** 上下文结构校验：缺省、非对象、白名单、字段类型 */
describe('parseFeatureEnvelope 上下文校验', () => {
  it('featureContext缺省时结果不含context字段', () => {
    const result = parseFeatureEnvelope({ featureType: 'terminal' });
    expect(result).toEqual({ ok: true, value: { featureType: 'terminal' } });
    expect(result.ok && 'featureContext' in result.value).toBe(false);
  });

  it('featureContext非对象返回invalid_context', () => {
    expectError({ featureContext: null }, 'invalid_context');
    expectError({ featureContext: 'ctx' }, 'invalid_context');
    expectError({ featureContext: [] }, 'invalid_context');
    expectError({ featureContext: 1 }, 'invalid_context');
  });

  it('featureContext为非普通对象时返回invalid_context', () => {
    expectError({ featureContext: new Map() }, 'invalid_context');
    expectError({ featureContext: new Date() }, 'invalid_context');
    expectError({ featureContext: new (class {})() }, 'invalid_context');
  });

  it('其余合法字段全部保留', () => {
    const result = parseFeatureEnvelope({
      featureType: 'browser',
      featureContext: {
        mode: 'opencode',
        terminalSnapshot: 'npm test',
        quickActions: ['run', 'stop'],
        browserTab: { url: 'https://a.example', title: 'A' },
        screenshotId: 'shot-1',
        cwd: 'd:/repo',
        terminalTitle: 'build',
        sessionKey: 's-1',
      },
    });
    expect(result).toEqual({
      ok: true,
      value: {
        featureType: 'browser',
        featureContext: {
          mode: 'opencode',
          terminalSnapshot: 'npm test',
          quickActions: ['run', 'stop'],
          browserTab: { url: 'https://a.example', title: 'A' },
          screenshotId: 'shot-1',
          cwd: 'd:/repo',
          terminalTitle: 'build',
          sessionKey: 's-1',
        },
      },
    });
  });

  it('终端寻址字段必须为受限字符串', () => {
    expect(
      parseFeatureEnvelope({
        featureContext: { cwd: text(2_000), terminalTitle: text(500), sessionKey: text(500) },
      }).ok,
    ).toBe(true);
    expectError({ featureContext: { cwd: text(2_001) } }, 'invalid_context');
    expectError({ featureContext: { terminalTitle: text(501) } }, 'invalid_context');
    expectError({ featureContext: { sessionKey: text(501) } }, 'invalid_context');
    expectError({ featureContext: { cwd: 1 } }, 'invalid_context');
    expectError({ featureContext: { terminalTitle: null } }, 'invalid_context');
    expectError({ featureContext: { sessionKey: ['s-1'] } }, 'invalid_context');
  });

  it('智能体身份字段按白名单解析并限制长度', () => {
    expect(
      parseFeatureEnvelope({
        featureContext: { agentId: 'custom:reviewer', agentType: 'claudeCode' },
      }),
    ).toEqual({
      ok: true,
      value: {
        featureType: 'app',
        featureContext: { agentId: 'custom:reviewer', agentType: 'claudeCode' },
      },
    });
    expect(
      parseFeatureEnvelope({ featureContext: { agentId: text(500), agentType: text(100) } }).ok,
    ).toBe(true);
    expectError({ featureContext: { agentId: text(501) } }, 'invalid_context');
    expectError({ featureContext: { agentType: text(101) } }, 'invalid_context');
    expectError({ featureContext: { agentId: 1 } }, 'invalid_context');
    expectError({ featureContext: { agentType: ['claudeCode'] } }, 'invalid_context');
    expectError({ featureContext: { agentId: null } }, 'invalid_context');
  });

  it('拒绝上下文中的越界字段', () => {
    expectError({ featureContext: { foo: 1 } }, 'invalid_context');
  });

  it('拒绝信封顶层的越界字段', () => {
    expectError({ featureType: 'app', foo: 1 }, 'invalid_context');
  });

  it('mode必须是三个枚举值之一', () => {
    expect(parseFeatureEnvelope({ featureContext: { mode: 'resident' } }).ok).toBe(true);
    expect(parseFeatureEnvelope({ featureContext: { mode: 'claude' } }).ok).toBe(true);
    expectError({ featureContext: { mode: 'shell' } }, 'invalid_context');
    expectError({ featureContext: { mode: 1 } }, 'invalid_context');
  });

  it('terminalSnapshot必须为字符串且不超过20万字符', () => {
    expect(parseFeatureEnvelope({ featureContext: { terminalSnapshot: text(200_000) } }).ok).toBe(true);
    expectError({ featureContext: { terminalSnapshot: text(200_001) } }, 'invalid_context');
    expectError({ featureContext: { terminalSnapshot: 1 } }, 'invalid_context');
  });

  it('quickActions必须为不超过20项、单项不超过200字符的字符串数组', () => {
    expect(parseFeatureEnvelope({ featureContext: { quickActions: [] } }).ok).toBe(true);
    expect(parseFeatureEnvelope({ featureContext: { quickActions: new Array(20).fill('ok') } }).ok).toBe(true);
    expectError({ featureContext: { quickActions: new Array(21).fill('ok') } }, 'invalid_context');
    expectError({ featureContext: { quickActions: 'run' } }, 'invalid_context');
    expectError({ featureContext: { quickActions: ['ok', text(201)] } }, 'invalid_context');
    expectError({ featureContext: { quickActions: ['ok', 1] } }, 'invalid_context');
  });

  it('browserTab仅允许url与title两个字符串键', () => {
    expectError({ featureContext: { browserTab: { url: 'https://a.example' } } }, 'invalid_context');
    expectError({ featureContext: { browserTab: { url: 1, title: 'A' } } }, 'invalid_context');
    expectError({ featureContext: { browserTab: { url: text(2_001), title: 'A' } } }, 'invalid_context');
    expectError({ featureContext: { browserTab: { url: 'https://a.example', title: 'A', extra: 1 } } }, 'invalid_context');
    expectError({ featureContext: { browserTab: null } }, 'invalid_context');
    expectError(
      { featureContext: { browserTab: { url: 'https://a.example', title: 'A', [Symbol('extra')]: 1 } } },
      'invalid_context'
    );
    expect(parseFeatureEnvelope({
      featureContext: { browserTab: { url: text(2_000), title: text(2_000) } },
    }).ok).toBe(true);
  });

  it('screenshotId必须为不超过200字符的字符串', () => {
    expect(parseFeatureEnvelope({ featureContext: { screenshotId: text(200) } }).ok).toBe(true);
    expectError({ featureContext: { screenshotId: text(201) } }, 'invalid_context');
    expectError({ featureContext: { screenshotId: 7 } }, 'invalid_context');
  });
});

/** 原型污染防护：危险键名一律拒绝且不污染全局原型 */
describe('parseFeatureEnvelope 原型污染防护', () => {
  it('context中出现__proto__时拒绝且不污染Object.prototype', () => {
    const polluted = JSON.parse('{"featureContext":{"__proto__":{"polluted":true}}}');
    expectError(polluted, 'invalid_context');
    const globalProbe = {} as Record<string, unknown>;
    expect(globalProbe.polluted).toBeUndefined();
  });

  it('constructor与prototype键名一律拒绝', () => {
    const withConstructor = JSON.parse('{"featureContext":{"constructor":{"prototype":{"x":1}}}}');
    expectError(withConstructor, 'invalid_context');
    const withPrototype = JSON.parse('{"featureContext":{"prototype":{"x":1}}}');
    expectError(withPrototype, 'invalid_context');
    expectError(JSON.parse('{"__proto__":{"y":1}}'), 'invalid_context');
  });
});

/** 返回值必须是深拷贝的新对象，不得与入参共享引用 */
describe('parseFeatureEnvelope 返回值隔离', () => {
  it('返回值与入参不是同一引用', () => {
    const input = {
      featureType: 'terminal',
      featureContext: {
        quickActions: ['run'],
        browserTab: { url: 'https://a.example', title: 'A' },
      },
    };
    const result = parseFeatureEnvelope(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).not.toBe(input);
    expect(result.value.featureContext).not.toBe(input.featureContext);
    expect(result.value.featureContext?.quickActions).not.toBe(input.featureContext.quickActions);
    expect(result.value.featureContext?.browserTab).not.toBe(input.featureContext.browserTab);
  });

  it('修改返回值不影响入参', () => {
    const input = { featureContext: { quickActions: ['run'], screenshotId: 'shot-1' } };
    const result = parseFeatureEnvelope(input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    result.value.featureContext?.quickActions?.push('extra');
    expect(input.featureContext.quickActions).toEqual(['run']);
  });
});
