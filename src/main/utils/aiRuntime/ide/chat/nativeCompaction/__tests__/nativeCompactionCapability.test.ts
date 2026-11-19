/**
 * 原生压缩能力判定单测
 *
 * 覆盖官方 Anthropic、自建代理、Bedrock、聚合端点四类判定，
 * 并锁定「禁止按厂商粗判」的判定口径。
 */
import {
  judgeNativeCompaction,
  NativeCompactionReason,
  selectNativeCompactionTarget,
  type NativeCompactionCapabilityInput,
} from '../nativeCompactionCapability';

/** 构造判定输入的便捷函数 */
function makeInput(overrides: Partial<NativeCompactionCapabilityInput> = {}): NativeCompactionCapabilityInput {
  return {
    vendorId: 'anthropic',
    apiProtocol: 'anthropic-messages',
    modelId: 'claude-opus-4-6',
    baseUrl: 'https://api.anthropic.com',
    ...overrides,
  };
}

/** 备份并返回环境变量恢复函数 */
function withEnvBaseUrl(value: string | undefined): () => void {
  const previous = process.env.ANTHROPIC_BASE_URL;
  if (value === undefined) {
    delete process.env.ANTHROPIC_BASE_URL;
  } else {
    process.env.ANTHROPIC_BASE_URL = value;
  }
  return () => {
    if (previous === undefined) {
      delete process.env.ANTHROPIC_BASE_URL;
    } else {
      process.env.ANTHROPIC_BASE_URL = previous;
    }
  };
}

describe('judgeNativeCompaction · 官方 Anthropic 端点', () => {
  it('官方端点 + 名录内模型判为可用', () => {
    const result = judgeNativeCompaction(makeInput());
    expect(result.supported).toBe(true);
    expect(result.line).toBe('anthropic-messages');
    expect(result.reason).toBeUndefined();
  });

  it('官方端点带 /v1 后缀同样判为可用', () => {
    const result = judgeNativeCompaction(makeInput({ baseUrl: 'https://api.anthropic.com/v1' }));
    expect(result.supported).toBe(true);
    expect(result.line).toBe('anthropic-messages');
  });

  it('未配置端点时回退官方站点并判为可用', () => {
    const result = judgeNativeCompaction(makeInput({ baseUrl: undefined }));
    expect(result.supported).toBe(true);
    expect(result.line).toBe('anthropic-messages');
  });

  it('名录内各模型族均可用', () => {
    for (const modelId of [
      'claude-fable-5',
      'claude-mythos-5',
      'claude-opus-4-6',
      'claude-opus-5-5',
      'claude-sonnet-4-6',
      'claude-haiku-5-5',
      'claude-mythos-preview',
    ]) {
      const result = judgeNativeCompaction(makeInput({ modelId }));
      expect({ modelId, supported: result.supported }).toEqual({ modelId, supported: true });
    }
  });
});

describe('judgeNativeCompaction · 模型名录闸门', () => {
  it('名录外模型判为不可用并给出原因', () => {
    for (const modelId of ['claude-haiku-4-5', 'claude-sonnet-4-5', 'claude-opus-4-5', 'gpt-5']) {
      const result = judgeNativeCompaction(makeInput({ modelId }));
      expect(result.supported).toBe(false);
      expect(result.line).toBe('none');
      expect(result.reason).toBe(NativeCompactionReason.ModelNotInAllowlist);
    }
  });

  it('版本号被折叠为整数的标识符不会误判为可用', () => {
    const result = judgeNativeCompaction(makeInput({ modelId: 'claude-opus-45' }));
    expect(result.supported).toBe(false);
    expect(result.reason).toBe(NativeCompactionReason.ModelNotInAllowlist);
  });
});

describe('judgeNativeCompaction · 自建代理端点', () => {
  it('自建代理端点默认不可用', () => {
    const result = judgeNativeCompaction(makeInput({ baseUrl: 'https://proxy.example' }));
    expect(result.supported).toBe(false);
    expect(result.line).toBe('none');
    expect(result.reason).toBe(NativeCompactionReason.EndpointNotSupported);
  });

  it('自建代理端点显式声明支持后判为可用', () => {
    const result = judgeNativeCompaction(
      makeInput({ baseUrl: 'https://proxy.example', remoteCompactionEnabled: true }),
    );
    expect(result.supported).toBe(true);
    expect(result.line).toBe('anthropic-messages');
  });

  it('环境变量重定向到自建代理后不可用', () => {
    const restore = withEnvBaseUrl('https://gateway.example.com');
    try {
      const result = judgeNativeCompaction(makeInput({ baseUrl: undefined }));
      expect(result.supported).toBe(false);
      expect(result.reason).toBe(NativeCompactionReason.EndpointNotSupported);
    } finally {
      restore();
    }
  });

  it('形似官方域名不被判为官方端点', () => {
    const result = judgeNativeCompaction(makeInput({ baseUrl: 'https://api.anthropic.com.evil.example' }));
    expect(result.supported).toBe(false);
    expect(result.reason).toBe(NativeCompactionReason.EndpointNotSupported);
  });
});

describe('judgeNativeCompaction · Bedrock 端点', () => {
  it('Bedrock Converse 协议 + AWS 运行时端点判为可用', () => {
    const result = judgeNativeCompaction(
      makeInput({
        vendorId: 'bedrock',
        apiProtocol: 'bedrock-converse',
        modelId: 'anthropic.claude-opus-4-8',
        baseUrl: 'https://bedrock-runtime.us-east-1.amazonaws.com',
      }),
    );
    expect(result.supported).toBe(true);
    expect(result.line).toBe('bedrock-converse');
  });

  it('Bedrock Converse 协议走网关时默认不可用', () => {
    const result = judgeNativeCompaction(
      makeInput({
        vendorId: 'bedrock',
        apiProtocol: 'bedrock-converse',
        modelId: 'anthropic.claude-opus-4-8',
        baseUrl: 'https://llm-gateway.example.com/bedrock',
      }),
    );
    expect(result.supported).toBe(false);
    expect(result.reason).toBe(NativeCompactionReason.EndpointNotSupported);
  });

  it('Bedrock Converse 协议走网关时显式声明支持后可用', () => {
    const result = judgeNativeCompaction(
      makeInput({
        vendorId: 'bedrock',
        apiProtocol: 'bedrock-converse',
        modelId: 'anthropic.claude-opus-4-8',
        baseUrl: 'https://llm-gateway.example.com/bedrock',
        remoteCompactionEnabled: true,
      }),
    );
    expect(result.supported).toBe(true);
    expect(result.line).toBe('bedrock-converse');
  });

  it('Bedrock Converse 线路名录外模型不可用', () => {
    const result = judgeNativeCompaction(
      makeInput({
        vendorId: 'bedrock',
        apiProtocol: 'bedrock-converse',
        modelId: 'anthropic.claude-sonnet-4-6',
        baseUrl: 'https://bedrock-runtime.us-east-1.amazonaws.com',
      }),
    );
    expect(result.supported).toBe(false);
    expect(result.reason).toBe(NativeCompactionReason.ModelNotInAllowlist);
  });

  it('Bedrock 的 Anthropic Messages 路由走 anthropic-messages 线路', () => {
    const result = judgeNativeCompaction(
      makeInput({
        vendorId: 'bedrock',
        modelId: 'anthropic.claude-opus-4-8',
        baseUrl: 'https://bedrock-runtime.us-east-1.amazonaws.com/anthropic',
      }),
    );
    expect(result.supported).toBe(true);
    expect(result.line).toBe('anthropic-messages');
  });
});

describe('judgeNativeCompaction · 聚合端点', () => {
  it('聚合厂商恒判为不可用', () => {
    for (const vendorId of ['openrouter', 'siliconflow']) {
      const result = judgeNativeCompaction(makeInput({ vendorId }));
      expect(result.supported).toBe(false);
      expect(result.line).toBe('none');
      expect(result.reason).toBe(NativeCompactionReason.AggregatedEndpoint);
    }
  });

  it('聚合厂商显式声明支持也不放行', () => {
    const result = judgeNativeCompaction(makeInput({ vendorId: 'openrouter', remoteCompactionEnabled: true }));
    expect(result.supported).toBe(false);
    expect(result.reason).toBe(NativeCompactionReason.AggregatedEndpoint);
  });
});

describe('judgeNativeCompaction · 协议与开关', () => {
  it('非原生压缩协议判为不可用', () => {
    for (const apiProtocol of ['openai-completions', 'openai-responses', 'google-gemini']) {
      const result = judgeNativeCompaction(makeInput({ apiProtocol }));
      expect(result.supported).toBe(false);
      expect(result.line).toBe('none');
      expect(result.reason).toBe(NativeCompactionReason.ProtocolNotSupported);
    }
  });

  it('全局开关关闭时整条线路不可用', () => {
    const result = judgeNativeCompaction(makeInput({ nativeCompactionEnabled: false }));
    expect(result.supported).toBe(false);
    expect(result.reason).toBe(NativeCompactionReason.Disabled);
  });

  it('端点显式关闭时不可用', () => {
    const result = judgeNativeCompaction(makeInput({ remoteCompactionEnabled: false }));
    expect(result.supported).toBe(false);
    expect(result.reason).toBe(NativeCompactionReason.RemoteDisabled);
  });
});

describe('judgeNativeCompaction · 禁止按厂商粗判', () => {
  it('同一厂商下不同端点给出不同结论', () => {
    const official = judgeNativeCompaction(makeInput({ baseUrl: 'https://api.anthropic.com' }));
    const proxy = judgeNativeCompaction(makeInput({ baseUrl: 'https://proxy.example' }));
    expect(official.supported).toBe(true);
    expect(proxy.supported).toBe(false);
  });

  it('同一端点下不同厂商给出不同结论', () => {
    const anthropic = judgeNativeCompaction(makeInput({ vendorId: 'anthropic' }));
    const aggregated = judgeNativeCompaction(makeInput({ vendorId: 'openrouter' }));
    expect(anthropic.supported).toBe(true);
    expect(aggregated.supported).toBe(false);
  });

  it('同一厂商同一协议下不同模型给出不同结论', () => {
    const supported = judgeNativeCompaction(makeInput({ modelId: 'claude-opus-4-6' }));
    const unsupported = judgeNativeCompaction(makeInput({ modelId: 'claude-sonnet-4-5' }));
    expect(supported.supported).toBe(true);
    expect(unsupported.supported).toBe(false);
  });
});

describe('selectNativeCompactionTarget · 当前模型优先与专用覆盖', () => {
  it('未配置专用覆盖且当前模型可用：沿用当前模型不切换', () => {
    const selection = selectNativeCompactionTarget({ main: makeInput() });
    expect(selection.reason).toBe('current-model');
    expect(selection.switched).toBe(false);
    expect(selection.target.modelId).toBe('claude-opus-4-6');
    expect(selection.target.apiProtocol).toBe('anthropic-messages');
    expect(selection.targetSupport.supported).toBe(true);
  });

  it('未配置专用覆盖且当前模型不可用：判定不可用（不自动换模型）', () => {
    const selection = selectNativeCompactionTarget({
      main: makeInput({ modelId: 'claude-sonnet-4-5' }),
    });
    expect(selection.reason).toBe('unavailable');
    expect(selection.switched).toBe(false);
    expect(selection.target.modelId).toBe('claude-sonnet-4-5');
    expect(selection.targetSupport.reason).toBe(NativeCompactionReason.ModelNotInAllowlist);
  });

  it('显式启用专用模型：切换目标模型且能力按目标判定', () => {
    const selection = selectNativeCompactionTarget({
      main: makeInput(),
      override: { enabled: true, model: 'claude-opus-4-7' },
    });
    expect(selection.reason).toBe('override');
    expect(selection.switched).toBe(true);
    expect(selection.target.modelId).toBe('claude-opus-4-7');
    expect(selection.targetSupport.supported).toBe(true);
  });

  it('专用配置不可用且当前模型可用：回退当前模型并保留完整回退记录', () => {
    const selection = selectNativeCompactionTarget({
      main: makeInput(),
      override: { enabled: true, model: 'claude-sonnet-4-5' },
    });
    expect(selection.reason).toBe('override-unsupported-fallback-current');
    expect(selection.switched).toBe(false);
    expect(selection.target.modelId).toBe('claude-opus-4-6');
    expect(selection.overrideFailure).toEqual({
      modelId: 'claude-sonnet-4-5',
      apiProtocol: 'anthropic-messages',
      reason: NativeCompactionReason.ModelNotInAllowlist,
    });
  });

  it('专用配置与当前模型均不可用：判定不可用且保留专用回退记录', () => {
    const selection = selectNativeCompactionTarget({
      main: makeInput({ modelId: 'claude-sonnet-4-5' }),
      override: { enabled: true, model: 'claude-sonnet-4-5' },
    });
    expect(selection.reason).toBe('unavailable');
    expect(selection.overrideFailure?.reason).toBe(NativeCompactionReason.ModelNotInAllowlist);
  });

  it('专用配置启用但显式关闭原生压缩时不生效', () => {
    const selection = selectNativeCompactionTarget({
      main: makeInput({ nativeCompactionEnabled: false }),
      override: { enabled: true, model: 'claude-opus-4-7' },
    });
    expect(selection.reason).toBe('unavailable');
    expect(selection.overrideFailure?.reason).toBe(NativeCompactionReason.Disabled);
  });
});
