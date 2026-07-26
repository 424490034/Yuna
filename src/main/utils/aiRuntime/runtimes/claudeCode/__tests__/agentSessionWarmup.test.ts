/**
 * @jest-environment node
 */
// info agentSessionWarmup 配置签名单元测试
// info 测试双层签名（rebuildSignature + liveSignature）和 hasConnectionConfigChanged

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info Mock electron-store（ESM 模块，jest 无法直接转换）
// info 返回空对象存储，避免 resumeToken 持久化逻辑干扰签名单元测试
jest.mock('electron-store', () => {
  return jest.fn().mockImplementation(() => ({
    get: () => ({}),
    set: () => undefined,
  }));
});

// info Mock settingsBuilder 模块（用于 H6 连接 pinning 测试）
jest.mock('../settingsBuilder', () => ({
  deriveRouteFacts: jest.fn(),
  resolveApiGatewayRuntime: jest.fn(),
  buildClaudeCodeSessionSettings: jest.fn(),
}));

// info Mock agentTools 模块（用于断裂点 3.1 测试 onMcpReconcile 回调）
// info 避免引入完整主进程工具链的 ESM 依赖
jest.mock('../agentTools', () => ({
  toolPolicySnapshotManager: {
    ensureSnapshot: jest.fn(),
    updateSnapshot: jest.fn(),
    getSnapshot: jest.fn().mockReturnValue(null),
    setPermissionMode: jest.fn(),
    update: jest.fn(),
    isDisabled: jest.fn().mockReturnValue(false),
    resolve: jest.fn().mockReturnValue(null),
    disposeSnapshot: jest.fn(),
    reset: jest.fn(),
    size: jest.fn().mockReturnValue(0),
  },
}));

import {
  deriveConnectionConfig,
  rebuildSignature,
  liveSignature,
  isSameSignature,
  hasConnectionConfigChanged,
  extractSystemPromptPrefix,
  buildClaudeCodeQueryRequestForAgentSession,
  type ToolPolicyFacts,
} from '../agentSessionWarmup';
// info 引入 settingsBuilder 的 mock 函数（jest.mock 已将其替换为 jest.fn）
// info 使用 require 拿到 jest.MockedFunction 类型，便于调用 mockReturnValue/mockImplementation
// eslint-disable-next-line @typescript-eslint/no-require-imports
const {
  deriveRouteFacts,
  buildClaudeCodeSessionSettings,
} = require('../settingsBuilder'); // eslint-disable-line @typescript-eslint/no-require-imports
import type {
  ConnectionConfigFacts,
  ToolPolicyFacts as TypesToolPolicyFacts,
} from '../types';

// info 构造基础 ConnectionConfigFacts 的工厂
function makeFacts(
  overrides: Partial<ConnectionConfigFacts> = {},
): ConnectionConfigFacts {
  return {
    cwd: '/project',
    model: 'claude-sonnet-4-20250514',
    systemPromptPrefix: '你是一个 AI 助手',
    maxTurns: 50,
    skills: [],
    mcpDefinitionFacts: [],
    envFingerprint: '',
    credentialsFingerprint: '',
    ...overrides,
  };
}

// info 构造基础 ToolPolicyFacts 的工厂
function makePolicyFacts(
  overrides: Partial<ToolPolicyFacts> = {},
): ToolPolicyFacts {
  return {
    permissionMode: 'plan',
    disabledTools: [],
    mcps: [],
    ...overrides,
  };
}

// info AC-01: deriveConnectionConfig 从 SDK Options 推导配置事实
describe('deriveConnectionConfig', () => {
  // info 测试用例 1: 基本选项推导（不包含 permissionMode）
  it('从基本选项推导配置事实，不包含 permissionMode', () => {
    const facts = deriveConnectionConfig({
      cwd: '/project',
      model: 'claude-sonnet-4-20250514',
      permissionMode: 'plan',
      systemPrompt: '你是一个 AI 助手',
      maxTurns: 50,
    } as never);

    expect(facts.cwd).toBe('/project');
    expect(facts.model).toBe('claude-sonnet-4-20250514');
    expect(facts.maxTurns).toBe(50);
    // info permissionMode 不再属于 ConnectionConfigFacts
    expect(
      (facts as unknown as Record<string, unknown>).permissionMode,
    ).toBeUndefined();
  });

  // info 测试用例 2: 缺省字段使用默认值
  it('缺省字段使用默认值', () => {
    const facts = deriveConnectionConfig({} as never);

    expect(facts.cwd).toBeDefined();
    expect(facts.model).toBe('unknown');
    expect(facts.maxTurns).toBeUndefined();
    expect(facts.skills).toEqual([]);
    expect(facts.mcpDefinitionFacts).toEqual([]);
    expect(facts.envFingerprint).toBe('');
  });

  // info 测试用例 3: systemPrompt 为数组时提取前缀
  it('systemPrompt 数组提取前缀', () => {
    const facts = deriveConnectionConfig({
      systemPrompt: ['第一行', '第二行', '第三行'],
    } as never);

    expect(facts.systemPromptPrefix).toContain('第一行');
  });

  // info 测试用例 4: systemPrompt 为 preset 对象时提取 append
  it('systemPrompt preset 对象提取 append', () => {
    const facts = deriveConnectionConfig({
      systemPrompt: {
        type: 'preset',
        preset: 'claude_code',
        append: '附加指令',
      },
    } as never);

    expect(facts.systemPromptPrefix).toContain('附加指令');
  });

  // info 测试用例 5: skills 提取并排序
  it('skills 提取并按字典序排序', () => {
    const facts = deriveConnectionConfig({
      skills: ['skill-b', 'skill-a', 'skill-c'],
    } as never);

    expect(facts.skills).toEqual(['skill-a', 'skill-b', 'skill-c']);
  });

  // info 测试用例 6: mcpServers 提取 MCP 定义事实
  it('mcpServers 提取 MCP 定义事实并按键排序', () => {
    const facts = deriveConnectionConfig({
      mcpServers: {
        'mcp-b': { type: 'stdio', command: 'node' },
        'mcp-a': { type: 'sse', url: 'http://localhost' },
      },
    } as never);

    expect(facts.mcpDefinitionFacts).toHaveLength(2);
    const ids = (facts.mcpDefinitionFacts as Array<{ mcpId: string }>).map(
      (f) => f.mcpId,
    );
    expect(ids).toEqual(['mcp-a', 'mcp-b']);
  });

  // info 测试用例 7: env 计算 envFingerprint
  it('env 计算环境变量指纹', () => {
    const facts = deriveConnectionConfig({
      env: { ANTHROPIC_API_KEY: 'sk-test', ANTHROPIC_BASE_URL: 'https://api' },
    } as never);

    expect(typeof facts.envFingerprint).toBe('string');
    expect(facts.envFingerprint?.length).toBe(64); // SHA-256 hex
  });

  // info 测试用例 8: env 中的 ANTHROPIC_API_KEY 计算凭证指纹
  it('env 中的 ANTHROPIC_API_KEY 计算凭证指纹', () => {
    const facts = deriveConnectionConfig({
      env: { ANTHROPIC_API_KEY: 'sk-test' },
    } as never);

    expect(typeof facts.credentialsFingerprint).toBe('string');
    expect(facts.credentialsFingerprint?.length).toBe(64); // SHA-256 hex
  });

  // info 测试用例 9: API key 变更导致凭证指纹变化
  it('API key 变更导致凭证指纹变化', () => {
    const facts1 = deriveConnectionConfig({
      env: { ANTHROPIC_API_KEY: 'sk-key1' },
    } as never);
    const facts2 = deriveConnectionConfig({
      env: { ANTHROPIC_API_KEY: 'sk-key2' },
    } as never);

    expect(facts1.credentialsFingerprint).not.toBe(
      facts2.credentialsFingerprint,
    );
  });

  // info 测试用例 10: 无认证材料时凭证指纹为空
  it('无认证材料时凭证指纹为空', () => {
    const facts = deriveConnectionConfig({
      env: { SOME_VAR: 'value' },
    } as never);

    expect(facts.credentialsFingerprint).toBe('');
  });

  // info 测试用例 11: ANTHROPIC_AUTH_TOKEN 也参与凭证指纹计算
  it('ANTHROPIC_AUTH_TOKEN 参与凭证指纹计算', () => {
    const facts = deriveConnectionConfig({
      env: { ANTHROPIC_AUTH_TOKEN: 'token-test' },
    } as never);

    expect(typeof facts.credentialsFingerprint).toBe('string');
    expect(facts.credentialsFingerprint?.length).toBe(64);
  });
});

// info AC-02: rebuildSignature 从配置事实重建 rebuild 签名
describe('rebuildSignature', () => {
  // info 测试用例 1: 签名不包含 permissionMode
  it('签名不包含 permissionMode', () => {
    const facts = makeFacts();
    const signature = rebuildSignature(facts);

    expect(signature).not.toContain('permissionMode');
  });

  // info 测试用例 2: 相同配置生成相同签名
  it('相同配置生成相同签名', () => {
    const facts = makeFacts();
    const sig1 = rebuildSignature(facts);
    const sig2 = rebuildSignature({ ...facts });

    expect(sig1).toBe(sig2);
  });

  // info 测试用例 3: cwd 变化影响签名
  it('cwd 变化导致签名变化', () => {
    const sig1 = rebuildSignature(makeFacts({ cwd: '/a' }));
    const sig2 = rebuildSignature(makeFacts({ cwd: '/b' }));

    expect(sig1).not.toBe(sig2);
  });

  // info 测试用例 4: model 变化影响签名
  it('model 变化导致签名变化', () => {
    const sig1 = rebuildSignature(makeFacts({ model: 'm1' }));
    const sig2 = rebuildSignature(makeFacts({ model: 'm2' }));

    expect(sig1).not.toBe(sig2);
  });

  // info 测试用例 5: systemPrompt 变化影响签名
  it('systemPromptPrefix 变化导致签名变化', () => {
    const sig1 = rebuildSignature(makeFacts({ systemPromptPrefix: 's1' }));
    const sig2 = rebuildSignature(makeFacts({ systemPromptPrefix: 's2' }));

    expect(sig1).not.toBe(sig2);
  });

  // info 测试用例 6: skills 变化影响签名
  it('skills 变化导致签名变化', () => {
    const sig1 = rebuildSignature(makeFacts({ skills: ['a'] }));
    const sig2 = rebuildSignature(makeFacts({ skills: ['b'] }));

    expect(sig1).not.toBe(sig2);
  });

  // info 测试用例 7: mcpDefinitionFacts 变化影响签名
  it('mcpDefinitionFacts 变化导致签名变化', () => {
    const sig1 = rebuildSignature(
      makeFacts({ mcpDefinitionFacts: [{ mcpId: 'a' }] }),
    );
    const sig2 = rebuildSignature(
      makeFacts({ mcpDefinitionFacts: [{ mcpId: 'b' }] }),
    );

    expect(sig1).not.toBe(sig2);
  });

  // info 测试用例 8: envFingerprint 变化影响签名
  it('envFingerprint 变化导致签名变化', () => {
    const sig1 = rebuildSignature(makeFacts({ envFingerprint: 'fp1' }));
    const sig2 = rebuildSignature(makeFacts({ envFingerprint: 'fp2' }));

    expect(sig1).not.toBe(sig2);
  });

  // info 测试用例 9: credentialsFingerprint 变化影响签名
  it('credentialsFingerprint 变化导致签名变化', () => {
    const sig1 = rebuildSignature(
      makeFacts({ credentialsFingerprint: 'cfp1' }),
    );
    const sig2 = rebuildSignature(
      makeFacts({ credentialsFingerprint: 'cfp2' }),
    );

    expect(sig1).not.toBe(sig2);
  });

  // info 测试用例 10: permissionMode 不影响 rebuild 签名
  it('permissionMode 不在 rebuild 签名中（无法通过 facts 传入）', () => {
    // info ConnectionConfigFacts 已无 permissionMode 字段
    const facts = makeFacts();
    expect(
      (facts as unknown as Record<string, unknown>).permissionMode,
    ).toBeUndefined();

    const signature = rebuildSignature(facts);
    expect(signature).not.toContain('permission');
  });
});

// info AC-03: liveSignature 从工具策略事实生成 live 签名
describe('liveSignature', () => {
  // info 测试用例 1: 签名包含 permissionMode/disabledTools/mcps
  it('签名包含 permissionMode/disabledTools/mcps', () => {
    const policy = makePolicyFacts({
      permissionMode: 'plan',
      disabledTools: ['Bash'],
      mcps: ['mcp1'],
    });
    const sig = liveSignature(policy);

    expect(sig).toContain('plan');
    expect(sig).toContain('Bash');
    expect(sig).toContain('mcp1');
  });

  // info 测试用例 2: 相同策略生成相同签名
  it('相同策略生成相同签名', () => {
    const policy = makePolicyFacts();
    expect(liveSignature(policy)).toBe(liveSignature({ ...policy }));
  });

  // info 测试用例 3: permissionMode 变化影响 live 签名
  it('permissionMode 变化导致 live 签名变化', () => {
    const sig1 = liveSignature(makePolicyFacts({ permissionMode: 'plan' }));
    const sig2 = liveSignature(makePolicyFacts({ permissionMode: 'direct' }));

    expect(sig1).not.toBe(sig2);
  });

  // info 测试用例 4: disabledTools 变化影响 live 签名
  it('disabledTools 变化导致 live 签名变化', () => {
    const sig1 = liveSignature(makePolicyFacts({ disabledTools: ['Bash'] }));
    const sig2 = liveSignature(makePolicyFacts({ disabledTools: ['Edit'] }));

    expect(sig1).not.toBe(sig2);
  });

  // info 测试用例 5: mcps 变化影响 live 签名
  it('mcps 变化导致 live 签名变化', () => {
    const sig1 = liveSignature(makePolicyFacts({ mcps: ['mcp1'] }));
    const sig2 = liveSignature(makePolicyFacts({ mcps: ['mcp2'] }));

    expect(sig1).not.toBe(sig2);
  });

  // info 测试用例 6: permissionMode 变化不影响 rebuild 签名（跨维度隔离验证）
  it('permissionMode 变化只影响 live 签名，不影响 rebuild 签名', () => {
    const facts = makeFacts();
    const rebuildSig = rebuildSignature(facts);

    // info 即使 permissionMode 不同，rebuild 签名保持不变
    const liveSig1 = liveSignature(makePolicyFacts({ permissionMode: 'plan' }));
    const liveSig2 = liveSignature(
      makePolicyFacts({ permissionMode: 'direct' }),
    );

    expect(liveSig1).not.toBe(liveSig2);
    expect(rebuildSig).not.toContain('permission');
  });
});

// info AC-04: isSameSignature 签名比较
describe('isSameSignature', () => {
  // info 测试用例 1: 相同签名返回 true
  it('相同签名返回 true', () => {
    expect(isSameSignature('sig1', 'sig1')).toBe(true);
  });

  // info 测试用例 2: 不同签名返回 false
  it('不同签名返回 false', () => {
    expect(isSameSignature('sig1', 'sig2')).toBe(false);
  });

  // info 测试用例 3: 空字符串比较
  it('空字符串比较', () => {
    expect(isSameSignature('', '')).toBe(true);
    expect(isSameSignature('', 'sig')).toBe(false);
  });
});

// info AC-05: hasConnectionConfigChanged 双层签名变更检测
describe('hasConnectionConfigChanged', () => {
  // info 测试用例 1: 相同配置和策略返回 changed=false
  it('相同配置和策略返回 changed=false', () => {
    const facts = makeFacts();
    const policy = makePolicyFacts();
    const result = hasConnectionConfigChanged(facts, { ...facts }, policy, {
      ...policy,
    });

    expect(result.changed).toBe(false);
    expect(result.requiresRebuild).toBe(false);
    expect(result.livePolicyChanged).toBe(false);
  });

  // info 测试用例 2: null oldFacts 返回 requiresRebuild=true
  it('null oldFacts 返回 requiresRebuild=true', () => {
    const facts = makeFacts();
    const policy = makePolicyFacts();
    const result = hasConnectionConfigChanged(null, facts, policy, {
      ...policy,
    });

    expect(result.changed).toBe(true);
    expect(result.requiresRebuild).toBe(true);
  });

  // info 测试用例 3: cwd 变化返回 requiresRebuild=true
  it('cwd 变化返回 requiresRebuild=true', () => {
    const policy = makePolicyFacts();
    const result = hasConnectionConfigChanged(
      makeFacts({ cwd: '/a' }),
      makeFacts({ cwd: '/b' }),
      policy,
      { ...policy },
    );

    expect(result.requiresRebuild).toBe(true);
    expect(result.livePolicyChanged).toBe(false);
  });

  // info 测试用例 4: model 变化返回 requiresRebuild=true
  it('model 变化返回 requiresRebuild=true', () => {
    const policy = makePolicyFacts();
    const result = hasConnectionConfigChanged(
      makeFacts({ model: 'm1' }),
      makeFacts({ model: 'm2' }),
      policy,
      { ...policy },
    );

    expect(result.requiresRebuild).toBe(true);
    expect(result.livePolicyChanged).toBe(false);
  });

  // info 测试用例 5: permissionMode 变化只返回 livePolicyChanged=true
  it('permissionMode 变化只返回 livePolicyChanged=true，requiresRebuild=false', () => {
    const facts = makeFacts();
    const result = hasConnectionConfigChanged(
      facts,
      { ...facts },
      makePolicyFacts({ permissionMode: 'plan' }),
      makePolicyFacts({ permissionMode: 'direct' }),
    );

    expect(result.requiresRebuild).toBe(false);
    expect(result.livePolicyChanged).toBe(true);
    expect(result.changed).toBe(true);
  });

  // info 测试用例 6: disabledTools 变化只返回 livePolicyChanged=true
  it('disabledTools 变化只返回 livePolicyChanged=true', () => {
    const facts = makeFacts();
    const result = hasConnectionConfigChanged(
      facts,
      { ...facts },
      makePolicyFacts({ disabledTools: ['Bash'] }),
      makePolicyFacts({ disabledTools: ['Edit'] }),
    );

    expect(result.requiresRebuild).toBe(false);
    expect(result.livePolicyChanged).toBe(true);
  });

  // info 测试用例 7: mcps 变化只返回 livePolicyChanged=true
  it('mcps 变化只返回 livePolicyChanged=true', () => {
    const facts = makeFacts();
    const result = hasConnectionConfigChanged(
      facts,
      { ...facts },
      makePolicyFacts({ mcps: ['mcp1'] }),
      makePolicyFacts({ mcps: ['mcp2'] }),
    );

    expect(result.requiresRebuild).toBe(false);
    expect(result.livePolicyChanged).toBe(true);
  });

  // info 测试用例 8: 同时 rebuild 和 live 变化，两者都为 true
  it('同时 rebuild 和 live 变化，requiresRebuild 和 livePolicyChanged 都为 true', () => {
    const result = hasConnectionConfigChanged(
      makeFacts({ cwd: '/a' }),
      makeFacts({ cwd: '/b' }),
      makePolicyFacts({ permissionMode: 'plan' }),
      makePolicyFacts({ permissionMode: 'direct' }),
    );

    expect(result.requiresRebuild).toBe(true);
    expect(result.livePolicyChanged).toBe(true);
    expect(result.changed).toBe(true);
  });

  // info 测试用例 9: null oldPolicyFacts 视为 live 变化
  it('null oldPolicyFacts 视为 livePolicyChanged=true', () => {
    const facts = makeFacts();
    const result = hasConnectionConfigChanged(
      facts,
      { ...facts },
      null,
      makePolicyFacts(),
    );

    expect(result.requiresRebuild).toBe(false);
    expect(result.livePolicyChanged).toBe(true);
  });

  // info 测试用例 10: systemPrompt 变化返回 requiresRebuild=true
  it('systemPrompt 变化返回 requiresRebuild=true', () => {
    const policy = makePolicyFacts();
    const result = hasConnectionConfigChanged(
      makeFacts({ systemPromptPrefix: 's1' }),
      makeFacts({ systemPromptPrefix: 's2' }),
      policy,
      { ...policy },
    );

    expect(result.requiresRebuild).toBe(true);
  });

  // info 测试用例 11: credentialsFingerprint 变化返回 requiresRebuild=true
  it('credentialsFingerprint 变化返回 requiresRebuild=true', () => {
    const policy = makePolicyFacts();
    const result = hasConnectionConfigChanged(
      makeFacts({ credentialsFingerprint: 'cfp1' }),
      makeFacts({ credentialsFingerprint: 'cfp2' }),
      policy,
      { ...policy },
    );

    expect(result.requiresRebuild).toBe(true);
    expect(result.livePolicyChanged).toBe(false);
  });
});

// info AC-06: extractSystemPromptPrefix 提取系统提示词前缀
describe('extractSystemPromptPrefix', () => {
  // info 测试用例 1: 字符串直接截取前 100 字符
  it('字符串直接截取前 100 字符', () => {
    const prefix = extractSystemPromptPrefix('x'.repeat(200));
    expect(prefix.length).toBe(100);
  });

  // info 测试用例 2: 短字符串返回原样
  it('短字符串返回原样', () => {
    const prefix = extractSystemPromptPrefix('你好');
    expect(prefix).toBe('你好');
  });

  // info 测试用例 3: 数组 join 后提取
  it('数组 join 后提取', () => {
    const prefix = extractSystemPromptPrefix(['行1', '行2']);
    expect(prefix).toContain('行1');
    expect(prefix).toContain('行2');
  });

  // info 测试用例 4: preset 对象提取 append
  it('preset 对象提取 append', () => {
    const prefix = extractSystemPromptPrefix({
      type: 'preset',
      preset: 'claude_code',
      append: '附加指令',
    });
    expect(prefix).toContain('附加指令');
  });

  // info 测试用例 5: undefined 返回空字符串
  it('undefined 返回空字符串', () => {
    expect(extractSystemPromptPrefix(undefined)).toBe('');
  });

  // info 测试用例 6: null 返回空字符串
  it('null 返回空字符串', () => {
    expect(extractSystemPromptPrefix(null as unknown as undefined)).toBe('');
  });
});

// info AC-07: fingerprintCredentials 凭证指纹计算
describe('fingerprintCredentials', () => {
  // info 测试用例 1: 对密钥材料列表计算 SHA-256 指纹
  it('计算 SHA-256 指纹', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { fingerprintCredentials } = require('../agentSessionWarmup');
    const fingerprint = fingerprintCredentials(['key1', 'key2']);
    expect(typeof fingerprint).toBe('string');
    expect(fingerprint.length).toBe(64); // SHA-256 hex 长度
  });

  // info 测试用例 2: 相同材料生成相同指纹
  it('相同材料生成相同指纹', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { fingerprintCredentials } = require('../agentSessionWarmup');
    const fp1 = fingerprintCredentials(['secret1', 'secret2']);
    const fp2 = fingerprintCredentials(['secret2', 'secret1']); // 顺序无关
    expect(fp1).toBe(fp2);
  });

  // info 测试用例 3: 不同材料生成不同指纹
  it('不同材料生成不同指纹', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { fingerprintCredentials } = require('../agentSessionWarmup');
    const fp1 = fingerprintCredentials(['secret1']);
    const fp2 = fingerprintCredentials(['secret2']);
    expect(fp1).not.toBe(fp2);
  });

  // info 测试用例 4: 空材料列表返回指纹
  it('空材料列表返回指纹', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { fingerprintCredentials } = require('../agentSessionWarmup');
    const fingerprint = fingerprintCredentials([]);
    expect(typeof fingerprint).toBe('string');
    expect(fingerprint.length).toBe(64);
  });
});

// info AC-08: deriveMcpDefinitionFacts MCP 定义事实推导
describe('deriveMcpDefinitionFacts', () => {
  // info 测试用例 1: 从 MCP 配置列表推导事实
  it('推导 MCP 配置事实', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { deriveMcpDefinitionFacts } = require('../agentSessionWarmup');
    const configs = [
      {
        id: 'mcp1',
        name: 'Server1',
        transport: 'stdio',
        command: 'node',
        args: ['server.js'],
        env: { KEY: 'val' },
        isActive: true,
      },
      {
        id: 'mcp2',
        name: 'Server2',
        transport: 'sse',
        baseUrl: 'http://localhost:8080',
        isActive: false,
      },
    ];
    const facts = deriveMcpDefinitionFacts(configs as never);
    expect(Array.isArray(facts)).toBe(true);
    expect(facts.length).toBe(2);
  });

  // info 测试用例 2: 空配置返回空数组
  it('空配置返回空数组', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { deriveMcpDefinitionFacts } = require('../agentSessionWarmup');
    expect(deriveMcpDefinitionFacts([])).toEqual([]);
  });

  // info 测试用例 3: undefined 返回空数组
  it('undefined 返回空数组', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { deriveMcpDefinitionFacts } = require('../agentSessionWarmup');
    expect(deriveMcpDefinitionFacts(undefined)).toEqual([]);
  });

  // info 测试用例 4: 按 ID 排序确保签名稳定
  it('按 ID 排序确保签名稳定', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { deriveMcpDefinitionFacts } = require('../agentSessionWarmup');
    const configs = [
      {
        id: 'b',
        name: 'B',
        transport: 'stdio',
        command: 'cmd',
        isActive: true,
      },
      {
        id: 'a',
        name: 'A',
        transport: 'stdio',
        command: 'cmd',
        isActive: true,
      },
    ];
    const facts = deriveMcpDefinitionFacts(configs as never);
    expect((facts[0] as Record<string, unknown>).mcpId).toBe('a');
    expect((facts[1] as Record<string, unknown>).mcpId).toBe('b');
  });
});

// info AC-09: captureMcpServerSnapshots MCP 快照捕获
describe('captureMcpServerSnapshots', () => {
  // info 测试用例 1: 从配置列表捕获快照
  it('捕获 MCP 服务器快照', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { captureMcpServerSnapshots } = require('../agentSessionWarmup');
    const configs = [
      {
        id: 'mcp1',
        name: 'Server1',
        transport: 'stdio',
        command: 'node',
        isActive: true,
      },
    ];
    const snapshots = captureMcpServerSnapshots(configs as never);
    expect(snapshots instanceof Map).toBe(true);
    expect(snapshots.size).toBe(1);
    expect(snapshots.get('mcp1')?.name).toBe('Server1');
  });

  // info 测试用例 2: undefined 配置返回空 Map
  it('undefined 配置返回空 Map', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { captureMcpServerSnapshots } = require('../agentSessionWarmup');
    const snapshots = captureMcpServerSnapshots(undefined);
    expect(snapshots instanceof Map).toBe(true);
    expect(snapshots.size).toBe(0);
  });

  // info 测试用例 3: 空配置返回空 Map
  it('空配置返回空 Map', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { captureMcpServerSnapshots } = require('../agentSessionWarmup');
    const snapshots = captureMcpServerSnapshots([]);
    expect(snapshots.size).toBe(0);
  });
});

// info AC-10: mergeRuntimeSettings 运行时设置合并
describe('mergeRuntimeSettings', () => {
  // info 测试用例 1: 合并路由信息到设置环境变量
  it('合并路由信息到环境变量', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { mergeRuntimeSettings } = require('../agentSessionWarmup');
    const settings = {
      cwd: '/project',
      env: { EXISTING: 'val' },
      mcpServers: undefined,
      systemPrompt: 'test',
      permissionMode: 'plan',
    };
    const route = {
      routing: 'direct' as const,
      apiKey: 'sk-ant-test',
      baseUrl: 'https://api.anthropic.com',
      modelIds: { primary: 'claude-sonnet-4-20250514' },
    };
    const merged = mergeRuntimeSettings(settings, route);
    expect(merged.env.ANTHROPIC_API_KEY).toBe('sk-ant-test');
    expect(merged.env.ANTHROPIC_AUTH_TOKEN).toBe('sk-ant-test');
    expect(merged.env.ANTHROPIC_BASE_URL).toBe('https://api.anthropic.com');
    expect(merged.env.ANTHROPIC_MODEL).toBe('claude-sonnet-4-20250514');
    expect(merged.env.EXISTING).toBe('val');
  });

  // info 测试用例 2: 合并 modelIds 多个模型
  it('合并 modelIds 多个模型', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { mergeRuntimeSettings } = require('../agentSessionWarmup');
    const settings = {
      cwd: '/project',
      env: {},
      mcpServers: undefined,
      systemPrompt: 'test',
      permissionMode: 'plan',
    };
    const route = {
      routing: 'direct' as const,
      modelIds: {
        primary: 'claude-sonnet-4',
        opus: 'claude-opus-4',
        sonnet: 'claude-sonnet-4',
        haiku: 'claude-haiku-4',
      },
    };
    const merged = mergeRuntimeSettings(settings, route);
    expect(merged.env.ANTHROPIC_MODEL).toBe('claude-sonnet-4');
    expect(merged.env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('claude-opus-4');
    expect(merged.env.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe('claude-sonnet-4');
    expect(merged.env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe('claude-haiku-4');
  });

  // info 测试用例 3: 无路由信息时保持不变
  it('无路由信息时保持不变', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { mergeRuntimeSettings } = require('../agentSessionWarmup');
    const settings = {
      cwd: '/project',
      env: { EXISTING: 'val' },
      mcpServers: undefined,
      systemPrompt: 'test',
      permissionMode: 'plan',
    };
    const route = {
      routing: 'direct' as const,
    };
    const merged = mergeRuntimeSettings(settings, route);
    expect(merged.env.EXISTING).toBe('val');
    expect(merged.env.ANTHROPIC_MODEL).toBeUndefined();
    expect(merged.env.ANTHROPIC_API_KEY).toBeUndefined();
  });
});

// info AC-11: toolPolicyFactsEqual 工具策略事实比较
describe('toolPolicyFactsEqual', () => {
  // info 测试用例 1: 相同事实返回 true
  it('相同事实返回 true', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { toolPolicyFactsEqual } = require('../agentSessionWarmup');
    const a = { permissionMode: 'plan', disabledTools: [], mcps: ['mcp1'] };
    const b = { permissionMode: 'plan', disabledTools: [], mcps: ['mcp1'] };
    expect(toolPolicyFactsEqual(a, b)).toBe(true);
  });

  // info 测试用例 2: 不同权限模式返回 false
  it('不同权限模式返回 false', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { toolPolicyFactsEqual } = require('../agentSessionWarmup');
    const a = { permissionMode: 'plan', disabledTools: [], mcps: [] };
    const b = { permissionMode: 'direct', disabledTools: [], mcps: [] };
    expect(toolPolicyFactsEqual(a, b)).toBe(false);
  });

  // info 测试用例 3: 不同禁用工具列表返回 false
  it('不同禁用工具列表返回 false', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { toolPolicyFactsEqual } = require('../agentSessionWarmup');
    const a = { permissionMode: 'plan', disabledTools: ['Bash'], mcps: [] };
    const b = { permissionMode: 'plan', disabledTools: ['Edit'], mcps: [] };
    expect(toolPolicyFactsEqual(a, b)).toBe(false);
  });

  // info 测试用例 4: 不同 MCP 列表返回 false
  it('不同 MCP 列表返回 false', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { toolPolicyFactsEqual } = require('../agentSessionWarmup');
    const a = { permissionMode: 'plan', disabledTools: [], mcps: ['mcp1'] };
    const b = { permissionMode: 'plan', disabledTools: [], mcps: ['mcp2'] };
    expect(toolPolicyFactsEqual(a, b)).toBe(false);
  });
});

// info AC-12: deriveToolPolicyFacts 从 SDK Options 推导工具策略事实
describe('deriveToolPolicyFacts', () => {
  // info 测试用例 1: 从 Options 推导策略事实
  it('推导策略事实', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { deriveToolPolicyFacts } = require('../agentSessionWarmup');
    const facts = deriveToolPolicyFacts({
      permissionMode: 'plan',
      disallowedTools: ['Bash', 'Edit'],
      mcpServers: { mcp1: {}, mcp2: {} },
    } as never);
    expect(facts.permissionMode).toBe('plan');
    expect(facts.disabledTools).toEqual(['Bash', 'Edit']);
    expect(facts.mcps).toEqual(['mcp1', 'mcp2']);
  });

  // info 测试用例 2: 无 MCP 服务器时返回空列表
  it('无 MCP 服务器时返回空列表', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { deriveToolPolicyFacts } = require('../agentSessionWarmup');
    const facts = deriveToolPolicyFacts({} as never);
    expect(facts.mcps).toEqual([]);
  });
});

// info AC-13: logConnectionConfigChange 连接配置变更日志
describe('logConnectionConfigChange', () => {
  // info 测试用例 1: 首次连接记录 info 日志
  it('首次连接记录 info 日志', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { logConnectionConfigChange } = require('../agentSessionWarmup');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const logger = require('../../../../logger').aiLogger;
    const newFacts = makeFacts();
    logConnectionConfigChange(null, newFacts);
    expect(logger.info).toHaveBeenCalledWith(
      expect.stringContaining('[agentSessionWarmup] 首次连接配置'),
      expect.any(Object),
    );
  });

  // info 测试用例 2: 配置变更记录变更日志
  it('配置变更记录变更日志', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { logConnectionConfigChange } = require('../agentSessionWarmup');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const logger = require('../../../../logger').aiLogger;
    const oldFacts = makeFacts({ cwd: '/a', model: 'm1' });
    const newFacts = makeFacts({ cwd: '/b', model: 'm2' });
    logConnectionConfigChange(oldFacts, newFacts);
    expect(logger.info).toHaveBeenCalledWith(
      expect.stringContaining('[agentSessionWarmup] 连接配置已变更'),
      expect.any(Object),
    );
  });

  // info 测试用例 3: credentialsFingerprint 变化记录变更日志
  it('credentialsFingerprint 变化记录变更日志', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { logConnectionConfigChange } = require('../agentSessionWarmup');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const logger = require('../../../../logger').aiLogger;
    const oldFacts = makeFacts({ credentialsFingerprint: 'cfp1' });
    const newFacts = makeFacts({ credentialsFingerprint: 'cfp2' });
    logConnectionConfigChange(oldFacts, newFacts);
    expect(logger.info).toHaveBeenCalledWith(
      expect.stringContaining('[agentSessionWarmup] 连接配置已变更'),
      expect.any(Object),
    );
  });
});

// info H1: 凭证指纹集成到预热 key（deriveConnectionConfig 级别验证）
describe('H1: 凭证指纹集成到连接配置签名', () => {
  // info 测试用例 1: 凭证变更后 rebuildSignature 变化
  it('凭证变更后 rebuildSignature 变化', () => {
    const sig1 = rebuildSignature(
      makeFacts({ credentialsFingerprint: 'fp-key-set-A' }),
    );
    const sig2 = rebuildSignature(
      makeFacts({ credentialsFingerprint: 'fp-key-set-B' }),
    );

    expect(sig1).not.toBe(sig2);
  });

  // info 测试用例 2: 相同凭证生成相同签名
  it('相同凭证生成相同签名', () => {
    const sig1 = rebuildSignature(
      makeFacts({ credentialsFingerprint: 'fp-same' }),
    );
    const sig2 = rebuildSignature(
      makeFacts({ credentialsFingerprint: 'fp-same' }),
    );

    expect(sig1).toBe(sig2);
  });

  // info 测试用例 3: rebuildSignature 包含 credentialsFingerprint 字段
  it('rebuildSignature 包含 credentialsFingerprint 字段', () => {
    const sig = rebuildSignature(
      makeFacts({ credentialsFingerprint: 'fp-test' }),
    );
    expect(sig).toContain('credentialsFingerprint');
    expect(sig).toContain('fp-test');
  });
});

// info H6: 连接 pinning（turn-scoped model 锁定）
describe('H6: 连接 pinning（turn-scoped model 锁定）', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    // info Mock 路由推导返回 direct 路由
    deriveRouteFacts.mockReturnValue({
      routing: 'direct',
      apiKey: 'sk-test',
      baseUrl: 'https://api.anthropic.com',
      model: 'claude-sonnet-4',
    });

    // info Mock 会话设置构建（根据传入参数返回对应 model）
    buildClaudeCodeSessionSettings.mockImplementation(
      async (params: {
        cwd: string;
        permissionMode: string;
        model?: string;
      }) => ({
        cwd: params.cwd,
        env: { ANTHROPIC_API_KEY: 'sk-test' },
        mcpServers: undefined,
        canUseTool: undefined,
        hooks: undefined,
        permissionMode: params.permissionMode,
        systemPrompt: '',
        model: params.model,
      }),
    );
  });

  // info 测试用例 1: connectionModelId 存在时使用锁定模型而非当前 model
  it('connectionModelId 存在时使用锁定模型而非当前 model', async () => {
    await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-1',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4-new',
      connectionModelId: 'claude-sonnet-4-old',
    });

    // info 验证路由推导使用了 connectionModelId
    expect(deriveRouteFacts).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'claude-sonnet-4-old' }),
    );

    // info 验证会话设置使用了 connectionModelId
    expect(buildClaudeCodeSessionSettings).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'claude-sonnet-4-old' }),
    );
  });

  // info 测试用例 2: connectionModelId 不存在时使用当前 model
  it('connectionModelId 不存在时使用当前 model', async () => {
    await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-1',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4-current',
    });

    // info 验证路由推导使用了 model
    expect(deriveRouteFacts).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'claude-sonnet-4-current' }),
    );
  });

  // info 测试用例 3: connectionModelId 与 model 相同时正常工作
  it('connectionModelId 与 model 相同时正常工作', async () => {
    await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-1',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
      connectionModelId: 'claude-sonnet-4',
    });

    // info 验证使用了相同的模型
    expect(deriveRouteFacts).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'claude-sonnet-4' }),
    );
  });

  // info 测试用例 4: 返回值包含 credentialsFingerprint
  it('返回值包含 credentialsFingerprint', async () => {
    const result = await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-1',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
    });

    expect(result).toHaveProperty('credentialsFingerprint');
    expect(typeof result.credentialsFingerprint).toBe('string');
  });

  // info 测试用例 5: external-cli 路由的 credentialsFingerprint 为固定值
  it('external-cli 路由的 credentialsFingerprint 为 external-cli', async () => {
    deriveRouteFacts.mockReturnValue({
      routing: 'external-cli',
      model: 'claude-sonnet-4',
    });

    const result = await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-1',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
    });

    expect(result.credentialsFingerprint).toBe('external-cli');
  });

  // info 测试用例 6: direct 路由的 credentialsFingerprint 基于 apiKey 计算
  it('direct 路由的 credentialsFingerprint 基于 apiKey 计算', async () => {
    deriveRouteFacts.mockReturnValue({
      routing: 'direct',
      apiKey: 'sk-ant-direct-key',
      model: 'claude-sonnet-4',
    });

    const result = await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-1',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
    });

    // info 验证凭证指纹是 SHA-256 hex（64 字符）
    expect(result.credentialsFingerprint).toHaveLength(64);
  });

  // info 测试用例 7: 活动轮次中模型变更不影响进行中的轮次
  it('活动轮次中模型变更不影响进行中的轮次', async () => {
    // info 模拟活动轮次创建时锁定到 old model
    await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-1',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4-new', // info mid-window 编辑后的新模型
      connectionModelId: 'claude-sonnet-4-old', // info 轮次创建时锁定的旧模型
    });

    // info 验证路由和设置都使用了锁定的旧模型
    expect(deriveRouteFacts).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'claude-sonnet-4-old' }),
    );
    expect(buildClaudeCodeSessionSettings).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'claude-sonnet-4-old' }),
    );
  });
});

// info N18: types.ts 的 ToolPolicyFacts 接口形状（mcps 字段 + toolPolicyRules 向后兼容）
describe('N18: types.ts ToolPolicyFacts 接口兼容性', () => {
  // info 测试用例 1: 接口接受 mcps 字段
  it('types.ts ToolPolicyFacts 接受 mcps 字段', () => {
    // info 赋值给 TypesToolPolicyFacts 类型的变量，验证 mcps 字段被接受
    const facts: TypesToolPolicyFacts = {
      permissionMode: 'plan',
      mcps: ['mcp-a', 'mcp-b'],
    };

    expect(facts.mcps).toEqual(['mcp-a', 'mcp-b']);
  });

  // info 测试用例 2: 保留 toolPolicyRules 字段（向后兼容）
  it('types.ts ToolPolicyFacts 保留 toolPolicyRules 字段', () => {
    // info 同时设置 toolPolicyRules 和 mcps，验证两者共存
    const facts: TypesToolPolicyFacts = {
      permissionMode: 'plan',
      toolPolicyRules: [{ tool: 'Bash', approval: 'prompt' }],
      mcps: ['mcp-x'],
    };

    expect(facts.toolPolicyRules).toHaveLength(1);
    expect(facts.mcps).toEqual(['mcp-x']);
  });

  // info 测试用例 3: mcps 字段可选（不设置时仍合法）
  it('mcps 字段可选，省略时接口仍合法', () => {
    // info 仅设置 permissionMode，mcps 可省略
    const facts: TypesToolPolicyFacts = {
      permissionMode: 'plan',
    };

    expect(facts.permissionMode).toBe('plan');
    expect(facts.mcps).toBeUndefined();
  });
});

// info 流程3+5: mcpServers 和 resume 完整链路验证
describe('流程3+5: mcpServers 和 resume 完整链路', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    // info Mock 路由推导返回 direct 路由
    deriveRouteFacts.mockReturnValue({
      routing: 'direct',
      apiKey: 'sk-test',
      baseUrl: 'https://api.anthropic.com',
      model: 'claude-sonnet-4',
    });

    // info Mock 会话设置构建，回传 mcpServers
    buildClaudeCodeSessionSettings.mockImplementation(
      async (params: {
        cwd: string;
        permissionMode: string;
        model?: string;
        mcpConfigs?: Array<{ name: string; id: string }>;
      }) => ({
        cwd: params.cwd,
        env: { ANTHROPIC_API_KEY: 'sk-test' },
        mcpServers: params.mcpConfigs?.length
          ? params.mcpConfigs.reduce<Record<string, unknown>>((acc, c) => {
              acc[c.name] = { type: 'sdk', name: c.name };
              return acc;
            }, {})
          : undefined,
        canUseTool: undefined,
        hooks: undefined,
        permissionMode: params.permissionMode,
        systemPrompt: '',
        model: params.model,
      }),
    );
  });

  // info 流程3: mcpConfigs 被传递到 buildClaudeCodeSessionSettings
  it('mcpConfigs 被传递到 buildClaudeCodeSessionSettings', async () => {
    const mcpConfigs = [
      {
        id: 'mcp-1',
        name: 'filesystem',
        shareWithOpenclaw: false,
        transport: 'inMemory' as const,
        isActive: true,
        autoStart: true,
        autoApproveTools: [],
        disabledTools: [],
        disabledAutoApproveTools: [],
        isTrusted: true,
        sortOrder: 0,
        createdAt: 0,
        updatedAt: 0,
      },
      {
        id: 'mcp-2',
        name: 'fetch',
        shareWithOpenclaw: false,
        transport: 'inMemory' as const,
        isActive: true,
        autoStart: true,
        autoApproveTools: [],
        disabledTools: [],
        disabledAutoApproveTools: [],
        isTrusted: true,
        sortOrder: 0,
        createdAt: 0,
        updatedAt: 0,
      },
    ];

    await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-1',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
      mcpConfigs,
    });

    // info 验证 mcpConfigs 被传递到 buildClaudeCodeSessionSettings
    expect(buildClaudeCodeSessionSettings).toHaveBeenCalledWith(
      expect.objectContaining({ mcpConfigs }),
    );
  });

  // info 流程3: sdkOptions.mcpServers 包含从 mcpConfigs 构建的服务器
  it('sdkOptions.mcpServers 包含从 mcpConfigs 构建的服务器', async () => {
    const mcpConfigs = [
      {
        id: 'mcp-1',
        name: 'filesystem',
        shareWithOpenclaw: false,
        transport: 'inMemory' as const,
        isActive: true,
        autoStart: true,
        autoApproveTools: [],
        disabledTools: [],
        disabledAutoApproveTools: [],
        isTrusted: true,
        sortOrder: 0,
        createdAt: 0,
        updatedAt: 0,
      },
    ];

    const result = await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-1',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
      mcpConfigs,
    });

    // info 验证 sdkOptions.mcpServers 包含 filesystem 服务器
    expect(result.sdkOptions.mcpServers).toBeDefined();
    expect(result.sdkOptions.mcpServers).toHaveProperty('filesystem');
  });

  // info 流程3: 不传 mcpConfigs 时 sdkOptions.mcpServers 为 undefined
  it('不传 mcpConfigs 时 sdkOptions.mcpServers 为 undefined', async () => {
    const result = await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-1',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
    });

    expect(result.sdkOptions.mcpServers).toBeUndefined();
  });

  // info 流程5: resume 参数被设置到 sdkOptions.resume
  it('resume 参数被设置到 sdkOptions.resume', async () => {
    const result = await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-1',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
      resume: 'sdk-session-id-123',
    });

    expect(result.sdkOptions.resume).toBe('sdk-session-id-123');
  });

  // info 流程5: 不传 resume 时 sdkOptions 不包含 resume 字段
  it('不传 resume 时 sdkOptions 不包含 resume 字段', async () => {
    const result = await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-1',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
    });

    expect(result.sdkOptions.resume).toBeUndefined();
  });

  // info 流程3+5: 同时传 mcpConfigs 和 resume 时两者都正确设置
  it('同时传 mcpConfigs 和 resume 时两者都正确设置', async () => {
    const mcpConfigs = [
      {
        id: 'mcp-1',
        name: 'memory',
        shareWithOpenclaw: false,
        transport: 'inMemory' as const,
        isActive: true,
        autoStart: true,
        autoApproveTools: [],
        disabledTools: [],
        disabledAutoApproveTools: [],
        isTrusted: true,
        sortOrder: 0,
        createdAt: 0,
        updatedAt: 0,
      },
    ];

    const result = await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-1',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
      mcpConfigs,
      resume: 'sdk-session-id-456',
    });

    // info 验证两者都正确设置
    expect(result.sdkOptions.mcpServers).toBeDefined();
    expect(result.sdkOptions.mcpServers).toHaveProperty('memory');
    expect(result.sdkOptions.resume).toBe('sdk-session-id-456');
  });
});

// info 流程5: resumeToken 持久化存储验证
describe('流程5: resumeToken 持久化存储', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const persistenceModule = require('../../../agentSession/persistence/AgentSessionMessageBackend');
  const {
    saveRuntimeResumeToken,
    getLastRuntimeResumeToken,
    clearRuntimeResumeToken,
  } = persistenceModule;

  beforeEach(() => {
    // info 每个测试前清理存储
    clearRuntimeResumeToken('test-session-persist');
    clearRuntimeResumeToken('test-session-empty');
  });

  // info 保存后可读取
  it('saveRuntimeResumeToken 保存后 getLastRuntimeResumeToken 可读取', () => {
    saveRuntimeResumeToken('test-session-persist', 'token-abc-123');

    expect(getLastRuntimeResumeToken('test-session-persist')).toBe(
      'token-abc-123',
    );
  });

  // info 未保存的会话返回 undefined
  it('未保存的会话 getLastRuntimeResumeToken 返回 undefined', () => {
    expect(getLastRuntimeResumeToken('test-session-empty')).toBeUndefined();
  });

  // info 多次保存覆盖旧值
  it('多次保存覆盖旧值，返回最新 token', () => {
    saveRuntimeResumeToken('test-session-persist', 'token-old');
    saveRuntimeResumeToken('test-session-persist', 'token-new');

    expect(getLastRuntimeResumeToken('test-session-persist')).toBe('token-new');
  });

  // info 清除后返回 undefined
  it('clearRuntimeResumeToken 清除后返回 undefined', () => {
    saveRuntimeResumeToken('test-session-persist', 'token-to-clear');
    clearRuntimeResumeToken('test-session-persist');

    expect(getLastRuntimeResumeToken('test-session-persist')).toBeUndefined();
  });

  // info 不同会话互不干扰
  it('不同会话的 token 互不干扰', () => {
    saveRuntimeResumeToken('test-session-persist', 'token-a');
    saveRuntimeResumeToken('test-session-empty', 'token-b');

    expect(getLastRuntimeResumeToken('test-session-persist')).toBe('token-a');
    expect(getLastRuntimeResumeToken('test-session-empty')).toBe('token-b');

    // info 清除一个不影响另一个
    clearRuntimeResumeToken('test-session-persist');
    expect(getLastRuntimeResumeToken('test-session-empty')).toBe('token-b');
  });
});

// info ============ 断裂点 3.1: MCP 工具发现后回写 toolPolicySnapshot ============
// info 验证 buildClaudeCodeQueryRequestForAgentSession 调用 buildClaudeCodeSessionSettings 时
// info 传入 sessionId 和 onMcpReconcile 回调，回调中刷新 toolPolicySnapshotManager
describe('断裂点 3.1: MCP 工具发现后回写 toolPolicySnapshot', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const {
    deriveRouteFacts,
    buildClaudeCodeSessionSettings,
  } = require('../settingsBuilder'); // eslint-disable-line @typescript-eslint/no-require-imports
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const {
    buildClaudeCodeQueryRequestForAgentSession,
  } = require('../agentSessionWarmup'); // eslint-disable-line @typescript-eslint/no-require-imports
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { toolPolicySnapshotManager } = require('../agentTools');

  beforeEach(() => {
    jest.clearAllMocks();

    // info Mock 路由推导返回 direct 路由
    deriveRouteFacts.mockReturnValue({
      routing: 'direct',
      apiKey: 'sk-test',
      baseUrl: 'https://api.anthropic.com',
      model: 'claude-sonnet-4',
    });

    // info Mock 会话设置构建
    buildClaudeCodeSessionSettings.mockImplementation(
      async (params: {
        cwd: string;
        permissionMode: string;
        model?: string;
      }) => ({
        cwd: params.cwd,
        env: { ANTHROPIC_API_KEY: 'sk-test' },
        mcpServers: undefined,
        canUseTool: undefined,
        hooks: undefined,
        permissionMode: params.permissionMode,
        systemPrompt: '',
        model: params.model,
      }),
    );
  });

  // info 测试用例 1: buildClaudeCodeSessionSettings 收到 sessionId 参数
  it('buildClaudeCodeSessionSettings 收到 sessionId 参数', async () => {
    await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-3-1',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
    });

    expect(buildClaudeCodeSessionSettings).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 'session-3-1' }),
    );
  });

  // info 测试用例 2: buildClaudeCodeSessionSettings 收到 onMcpReconcile 回调
  it('buildClaudeCodeSessionSettings 收到 onMcpReconcile 回调', async () => {
    await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-3-1-cb',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
    });

    expect(buildClaudeCodeSessionSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        onMcpReconcile: expect.any(Function),
      }),
    );
  });

  // info 测试用例 3: onMcpReconcile 回调调用 toolPolicySnapshotManager.ensureSnapshot
  it('onMcpReconcile 回调调用 toolPolicySnapshotManager.ensureSnapshot', async () => {
    let capturedCallback: (() => Promise<void> | void) | undefined;

    buildClaudeCodeSessionSettings.mockImplementationOnce(
      async (params: {
        cwd: string;
        permissionMode: string;
        model?: string;
        onMcpReconcile?: () => Promise<void> | void;
      }) => {
        capturedCallback = params.onMcpReconcile;
        return {
          cwd: params.cwd,
          env: {},
          mcpServers: undefined,
          canUseTool: undefined,
          hooks: undefined,
          permissionMode: params.permissionMode,
          systemPrompt: '',
          model: params.model,
        };
      },
    );

    await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-3-1-exec',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
    });

    // info 执行捕获的回调
    expect(capturedCallback).toBeDefined();
    await capturedCallback!();

    // info 验证 ensureSnapshot 被调用，参数包含 sessionId 和 permissionMode
    expect(toolPolicySnapshotManager.ensureSnapshot).toHaveBeenCalledWith(
      'session-3-1-exec',
      expect.objectContaining({
        permissionMode: 'plan',
      }),
    );
  });

  // info 测试用例 4: onMcpReconcile 回调透传 toolPolicyRules
  it('onMcpReconcile 回调透传 toolPolicyRules 给 ensureSnapshot', async () => {
    let capturedCallback: (() => Promise<void> | void) | undefined;
    const rules = [{ type: 'block', toolName: 'Bash' }] as never;

    buildClaudeCodeSessionSettings.mockImplementationOnce(
      async (params: {
        cwd: string;
        permissionMode: string;
        model?: string;
        onMcpReconcile?: () => Promise<void> | void;
      }) => {
        capturedCallback = params.onMcpReconcile;
        return {
          cwd: params.cwd,
          env: {},
          mcpServers: undefined,
          canUseTool: undefined,
          hooks: undefined,
          permissionMode: params.permissionMode,
          systemPrompt: '',
          model: params.model,
        };
      },
    );

    await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-3-1-rules',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
      toolPolicyRules: rules,
    });

    expect(capturedCallback).toBeDefined();
    await capturedCallback!();

    // info 验证 rules 被透传
    expect(toolPolicySnapshotManager.ensureSnapshot).toHaveBeenCalledWith(
      'session-3-1-rules',
      expect.objectContaining({
        permissionMode: 'plan',
        rules,
      }),
    );
  });

  // info 测试用例 5: onMcpReconcile 回调执行失败不抛出异常
  it('onMcpReconcile 回调执行失败不抛出异常', async () => {
    // info 模拟 ensureSnapshot 抛出异常
    (
      toolPolicySnapshotManager.ensureSnapshot as jest.Mock
    ).mockImplementationOnce(() => {
      throw new Error('snapshot error');
    });

    let capturedCallback: (() => Promise<void> | void) | undefined;

    buildClaudeCodeSessionSettings.mockImplementationOnce(
      async (params: {
        cwd: string;
        permissionMode: string;
        model?: string;
        onMcpReconcile?: () => Promise<void> | void;
      }) => {
        capturedCallback = params.onMcpReconcile;
        return {
          cwd: params.cwd,
          env: {},
          mcpServers: undefined,
          canUseTool: undefined,
          hooks: undefined,
          permissionMode: params.permissionMode,
          systemPrompt: '',
          model: params.model,
        };
      },
    );

    await buildClaudeCodeQueryRequestForAgentSession({
      sessionId: 'session-3-1-err',
      agentId: 'agent-1',
      cwd: '/project',
      permissionMode: 'plan',
      model: 'claude-sonnet-4',
    });

    // info 执行捕获的回调，不应抛出异常
    expect(capturedCallback).toBeDefined();
    await expect(capturedCallback!()).resolves.not.toThrow();
  });
});
