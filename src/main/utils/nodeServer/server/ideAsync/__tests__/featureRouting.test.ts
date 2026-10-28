import type { FeatureEnvelopeError } from '../featureEnvelope';
import { buildFeatureTurnContextBlock, extractFeatureTurnInput } from '../featureRouting';

/** 断言信封提取失败并返回指定错误码 */
function expectExtractError(payload: unknown, error: FeatureEnvelopeError): void {
  expect(extractFeatureTurnInput(payload)).toEqual({ ok: false, error });
}

/** 构造指定长度的字符串，用于截断边界校验 */
function text(length: number): string {
  return 'a'.repeat(length);
}

describe('extractFeatureTurnInput 信封提取', () => {
  it('缺省 featureType 且无上下文时回落到 app', () => {
    expect(extractFeatureTurnInput({ threadId: 't1', text: '你好' })).toEqual({
      ok: true,
      value: { featureType: 'app' },
    });
  });

  it('featureContext 为 undefined 时按缺省裁决', () => {
    expect(extractFeatureTurnInput({ featureType: 'terminal', featureContext: undefined })).toEqual({
      ok: true,
      value: { featureType: 'terminal' },
    });
  });

  it.each(['app', 'terminal', 'wallpaper', 'browser'] as const)(
    '接受合法 featureType：%s',
    (featureType) => {
      expect(extractFeatureTurnInput({ threadId: 't1', featureType })).toEqual({
        ok: true,
        value: { featureType },
      });
    },
  );

  it('terminal 上下文（模式 + 终端快照）原样提取', () => {
    /** 终端上下文 */
    const context = { mode: 'claude', terminalSnapshot: '$ pnpm test' } as const;
    expect(extractFeatureTurnInput({ featureType: 'terminal', featureContext: context })).toEqual({
      ok: true,
      value: { featureType: 'terminal', featureContext: context },
    });
  });

  it('terminal 寻址字段（cwd/terminalTitle/sessionKey）原样提取', () => {
    /** 终端寻址上下文 */
    const context = { mode: 'claude', cwd: 'd:/repo', terminalTitle: 'build', sessionKey: 's-1' } as const;
    expect(extractFeatureTurnInput({ featureType: 'terminal', featureContext: context })).toEqual({
      ok: true,
      value: { featureType: 'terminal', featureContext: context },
    });
  });

  it('wallpaper 上下文（截图标识）原样提取', () => {
    expect(
      extractFeatureTurnInput({
        featureType: 'wallpaper',
        featureContext: { screenshotId: 'shot-1' },
      }),
    ).toEqual({
      ok: true,
      value: { featureType: 'wallpaper', featureContext: { screenshotId: 'shot-1' } },
    });
  });

  it('智能体身份上下文（agentId/agentType）原样提取', () => {
    const context = { agentId: 'custom:reviewer', agentType: 'claudeCode' } as const;
    expect(extractFeatureTurnInput({ featureType: 'app', featureContext: context })).toEqual({
      ok: true,
      value: { featureType: 'app', featureContext: context },
    });
  });

  it('browser 上下文（标签页信息）原样提取', () => {
    expect(
      extractFeatureTurnInput({
        featureType: 'browser',
        featureContext: { browserTab: { url: 'https://example.com', title: '示例' } },
      }),
    ).toEqual({
      ok: true,
      value: {
        featureType: 'browser',
        featureContext: { browserTab: { url: 'https://example.com', title: '示例' } },
      },
    });
  });

  it('忽略聊天载荷的其它键，不因越界键拒绝合法信封', () => {
    expect(
      extractFeatureTurnInput({
        threadId: 't1',
        text: '看看这个页面',
        modelId: 'm1',
        parts: [{ type: 'text', text: 'hi' }],
        featureType: 'browser',
        featureContext: { quickActions: ['总结页面'] },
      }),
    ).toEqual({
      ok: true,
      value: { featureType: 'browser', featureContext: { quickActions: ['总结页面'] } },
    });
  });

  it('非法 featureType 返回 invalid_feature_type', () => {
    expectExtractError({ featureType: 'edge' }, 'invalid_feature_type');
    expectExtractError({ featureType: 1 }, 'invalid_feature_type');
    expectExtractError({ featureType: null }, 'invalid_feature_type');
    expectExtractError({ featureType: ['app'] }, 'invalid_feature_type');
  });

  it('非法 featureContext 返回 invalid_context', () => {
    expectExtractError({ featureContext: 'snapshot' }, 'invalid_context');
    expectExtractError({ featureContext: [] }, 'invalid_context');
    expectExtractError({ featureContext: { unknownField: 1 } }, 'invalid_context');
    expectExtractError({ featureContext: { mode: 'acp' } }, 'invalid_context');
    expectExtractError({ featureContext: { browserTab: { url: 1, title: 'x' } } }, 'invalid_context');
    expectExtractError({ featureContext: { quickActions: ['ok', 2] } }, 'invalid_context');
  });

  it('载荷非对象一律返回 invalid_context', () => {
    expectExtractError(null, 'invalid_context');
    expectExtractError(undefined, 'invalid_context');
    expectExtractError('terminal', 'invalid_context');
    expectExtractError(42, 'invalid_context');
    expectExtractError(['terminal'], 'invalid_context');
  });

  it('取值器抛错时不向上抛出异常', () => {
    const hostile = {
      /** 故意在读取时抛错的取值器 */
      get featureType(): string {
        throw new Error('boom');
      },
    };
    expectExtractError(hostile, 'invalid_context');
  });
});

describe('extractFeatureTurnInput 深拷贝边界', () => {
  it('featureContext 与其数组/对象字段均为新引用', () => {
    const payload = {
      featureType: 'terminal',
      featureContext: {
        terminalSnapshot: '$ top',
        quickActions: ['解释输出'],
        browserTab: { url: 'https://example.com', title: '示例' },
      },
    };
    const result = extractFeatureTurnInput(payload);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const context = result.value.featureContext;
    expect(context).not.toBe(payload.featureContext);
    expect(context?.quickActions).not.toBe(payload.featureContext.quickActions);
    expect(context?.browserTab).not.toBe(payload.featureContext.browserTab);
  });

  it('修改提取结果不会回写原始载荷', () => {
    const payload = {
      featureType: 'terminal',
      featureContext: {
        terminalSnapshot: '$ top',
        quickActions: ['解释输出'],
        browserTab: { url: 'https://example.com', title: '示例' },
      },
    };
    const result = extractFeatureTurnInput(payload);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const context = result.value.featureContext;
    if (!context) {
      return;
    }
    context.terminalSnapshot = 'changed';
    context.quickActions?.push('新增动作');
    if (context.browserTab) {
      context.browserTab.title = 'changed';
    }
    expect(payload.featureContext.terminalSnapshot).toBe('$ top');
    expect(payload.featureContext.quickActions).toEqual(['解释输出']);
    expect(payload.featureContext.browserTab.title).toBe('示例');
  });
});

describe('buildFeatureTurnContextBlock 轮次上下文块', () => {
  it('无 featureContext 时不注入（保持缺省行为）', () => {
    expect(buildFeatureTurnContextBlock({ featureType: 'app' })).toBeNull();
    expect(buildFeatureTurnContextBlock({ featureType: 'terminal' })).toBeNull();
  });

  it('terminal 上下文注入特性归属与终端快照', () => {
    const block = buildFeatureTurnContextBlock({
      featureType: 'terminal',
      featureContext: { mode: 'claude', terminalSnapshot: '$ pnpm test' },
    });
    expect(block).toContain('<feature-context feature="terminal">');
    expect(block).toContain('$ pnpm test');
    expect(block).toContain('claude');
    expect(block).toContain('</feature-context>');
  });

  it('browser 上下文注入标签页地址与标题', () => {
    const block = buildFeatureTurnContextBlock({
      featureType: 'browser',
      featureContext: { browserTab: { url: 'https://example.com', title: '示例页' } },
    });
    expect(block).toContain('https://example.com');
    expect(block).toContain('示例页');
  });

  it('terminal 域块注入 cwd/终端名且不外泄会话标识，非终端上下文不注入', () => {
    /** 终端域上下文块 */
    const block = buildFeatureTurnContextBlock({
      featureType: 'terminal',
      featureContext: { mode: 'claude', cwd: 'd:/repo', terminalTitle: 'build', sessionKey: 's-1' },
    });
    expect(block).toContain('d:/repo');
    expect(block).toContain('build');
    expect(block).not.toContain('s-1');
    /** 浏览域上下文块（无 mode/快照，且去除寻址字段后无内容） */
    const plain = buildFeatureTurnContextBlock({
      featureType: 'browser',
      featureContext: { cwd: 'd:/repo', terminalTitle: 'build' },
    });
    expect(plain).toBeNull();
  });

  it('截图标识不进入模型可见文本（仅终端/标签页等可见字段保留）', () => {
    /** 浏览器上下文（截图虚拟路径 + 标签页） */
    const block = buildFeatureTurnContextBlock({
      featureType: 'browser',
      featureContext: {
        screenshotId: '.yuna/ide-attachments/1700000000000-abc123-shot.png',
        browserTab: { url: 'https://example.com/a', title: '示例页' },
      },
    });
    expect(block).toContain('https://example.com/a');
    expect(block).not.toContain('.yuna/ide-attachments/');
    expect(block).not.toContain('screenshotId');

    // info 仅截图标识时去除后无可见字段，整块跳过
    expect(
      buildFeatureTurnContextBlock({
        featureType: 'browser',
        featureContext: { screenshotId: '.yuna/ide-attachments/a.png' },
      }),
    ).toBeNull();
  });

  it('智能体身份仅用于主进程路由，不注入模型可见上下文', () => {
    const block = buildFeatureTurnContextBlock({
      featureType: 'app',
      featureContext: {
        agentId: 'custom:reviewer',
        agentType: 'claudeCode',
        quickActions: ['解释'],
      },
    });
    expect(block).toContain('解释');
    expect(block).not.toContain('custom:reviewer');
    expect(block).not.toContain('claudeCode');
  });

  it('仅含智能体身份时不注入空上下文块', () => {
    expect(
      buildFeatureTurnContextBlock({
        featureType: 'app',
        featureContext: { agentId: 'custom:reviewer', agentType: 'claudeCode' },
      }),
    ).toBeNull();
  });

  it('超长终端快照按上限截断并标注', () => {
    const block = buildFeatureTurnContextBlock({
      featureType: 'terminal',
      featureContext: { terminalSnapshot: text(10_000) },
    });
    expect(block).not.toBeNull();
    expect(block).toContain('…（终端快照已截断）');
    expect(block).not.toContain(text(10_000));
  });

  it('构造上下文块不修改入参', () => {
    const envelope = {
      featureType: 'terminal' as const,
      featureContext: { terminalSnapshot: text(10_000), quickActions: ['解释输出'] },
    };
    buildFeatureTurnContextBlock(envelope);
    expect(envelope.featureContext.terminalSnapshot).toBe(text(10_000));
    expect(envelope.featureContext.quickActions).toEqual(['解释输出']);
  });
});
