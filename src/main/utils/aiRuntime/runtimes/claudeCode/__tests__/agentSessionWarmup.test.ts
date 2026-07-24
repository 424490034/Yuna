/**
 * @jest-environment node
 */
// info agentSessionWarmup 配置签名单元测试
// info 测试 deriveConnectionConfig / rebuildSignature / hasConnectionConfigChanged / isSameSignature / extractSystemPromptPrefix / logConnectionConfigChange

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  deriveConnectionConfig,
  rebuildSignature,
  isSameSignature,
  hasConnectionConfigChanged,
  extractSystemPromptPrefix,
} from '../agentSessionWarmup';

// info AC-01: deriveConnectionConfig 从 SDK Options 推导配置事实
describe('deriveConnectionConfig', () => {
  // info 测试用例 1: 基本选项推导
  it('从基本选项推导配置事实', () => {
    const facts = deriveConnectionConfig({
      cwd: '/project',
      model: 'claude-sonnet-4-20250514',
      permissionMode: 'plan',
      systemPrompt: '你是一个 AI 助手',
      maxTurns: 50,
    } as never);

    expect(facts.cwd).toBe('/project');
    expect(facts.model).toBe('claude-sonnet-4-20250514');
    expect(facts.permissionMode).toBe('plan');
    expect(facts.maxTurns).toBe(50);
  });

  // info 测试用例 2: 缺省字段使用默认值
  it('缺省字段使用默认值', () => {
    const facts = deriveConnectionConfig({} as never);

    expect(facts.cwd).toBeDefined(); // info 默认为 process.cwd()
    expect(facts.model).toBe('unknown');
    expect(facts.permissionMode).toBe('');
    expect(facts.maxTurns).toBeUndefined();
  });

  // info 测试用例 3: systemPrompt 为数组时提取前缀
  it('systemPrompt 数组提取前缀', () => {
    const facts = deriveConnectionConfig({
      systemPrompt: ['第一行', '第二行', '第三行'],
    } as never);

    // info 数组应被 join 后提取前缀
    expect(facts.systemPromptPrefix).toContain('第一行');
  });

  // info 测试用例 4: systemPrompt 为 preset 对象时提取 append
  it('systemPrompt preset 对象提取 append', () => {
    const facts = deriveConnectionConfig({
      systemPrompt: { type: 'preset', preset: 'claude_code', append: '附加指令' },
    } as never);

    expect(facts.systemPromptPrefix).toContain('附加指令');
  });
});

// info AC-02: rebuildSignature 从配置事实重建签名
describe('rebuildSignature', () => {
  // info 测试用例 1: 从配置事实生成 JSON 签名
  it('从配置事实生成 JSON 签名', () => {
    const facts = {
      cwd: '/project',
      model: 'claude-sonnet-4-20250514',
      permissionMode: 'plan',
      systemPromptPrefix: '你是一个 AI 助手',
      maxTurns: 50,
    };
    const signature = rebuildSignature(facts);

    expect(typeof signature).toBe('string');
    expect(signature).toContain('/project');
    expect(signature).toContain('claude-sonnet-4-20250514');
  });

  // info 测试用例 2: 相同配置生成相同签名
  it('相同配置生成相同签名', () => {
    const facts = { cwd: '/a', model: 'm', permissionMode: 'p', systemPromptPrefix: 's', maxTurns: 10 };
    const sig1 = rebuildSignature(facts);
    const sig2 = rebuildSignature({ ...facts });

    expect(sig1).toBe(sig2);
  });

  // info 测试用例 3: 不同配置生成不同签名
  it('不同配置生成不同签名', () => {
    const facts1 = { cwd: '/a', model: 'm1', permissionMode: 'p', systemPromptPrefix: 's', maxTurns: 10 };
    const facts2 = { cwd: '/a', model: 'm2', permissionMode: 'p', systemPromptPrefix: 's', maxTurns: 10 };
    const sig1 = rebuildSignature(facts1);
    const sig2 = rebuildSignature(facts2);

    expect(sig1).not.toBe(sig2);
  });
});

// info AC-03: isSameSignature 签名比较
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

// info AC-04: hasConnectionConfigChanged 检测配置变更
describe('hasConnectionConfigChanged', () => {
  // info 测试用例 1: 相同配置返回 false
  it('相同配置返回 false', () => {
    const facts = { cwd: '/a', model: 'm', permissionMode: 'p', systemPromptPrefix: 's', maxTurns: 10 };
    expect(hasConnectionConfigChanged(facts, { ...facts })).toBe(false);
  });

  // info 测试用例 2: 不同配置返回 true
  it('不同配置返回 true', () => {
    const oldFacts = { cwd: '/a', model: 'm', permissionMode: 'p', systemPromptPrefix: 's', maxTurns: 10 };
    const newFacts = { cwd: '/b', model: 'm', permissionMode: 'p', systemPromptPrefix: 's', maxTurns: 10 };
    expect(hasConnectionConfigChanged(oldFacts, newFacts)).toBe(true);
  });

  // info 测试用例 3: null oldFacts 返回 true
  it('null oldFacts 返回 true', () => {
    const facts = { cwd: '/a', model: 'm', permissionMode: 'p', systemPromptPrefix: 's', maxTurns: 10 };
    expect(hasConnectionConfigChanged(null, facts)).toBe(true);
  });
});

// info AC-05: extractSystemPromptPrefix 提取系统提示词前缀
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
    const prefix = extractSystemPromptPrefix({ type: 'preset', preset: 'claude_code', append: '附加指令' });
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

// info AC-06: fingerprintCredentials 凭证指纹计算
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

// info AC-07: deriveMcpDefinitionFacts MCP 定义事实推导
describe('deriveMcpDefinitionFacts', () => {
  // info 测试用例 1: 从 MCP 配置列表推导事实
  it('推导 MCP 配置事实', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { deriveMcpDefinitionFacts } = require('../agentSessionWarmup');
    const configs = [
      { id: 'mcp1', name: 'Server1', transport: 'stdio', command: 'node', args: ['server.js'], env: { KEY: 'val' }, isActive: true },
      { id: 'mcp2', name: 'Server2', transport: 'sse', baseUrl: 'http://localhost:8080', isActive: false },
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
      { id: 'b', name: 'B', transport: 'stdio', command: 'cmd', isActive: true },
      { id: 'a', name: 'A', transport: 'stdio', command: 'cmd', isActive: true },
    ];
    const facts = deriveMcpDefinitionFacts(configs as never);
    // info 应返回 a 的条目在前
    expect((facts[0] as Record<string, unknown>).mcpId).toBe('a');
    expect((facts[1] as Record<string, unknown>).mcpId).toBe('b');
  });
});

// info AC-08: captureMcpServerSnapshots MCP 快照捕获
describe('captureMcpServerSnapshots', () => {
  // info 测试用例 1: 从配置列表捕获快照
  it('捕获 MCP 服务器快照', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { captureMcpServerSnapshots } = require('../agentSessionWarmup');
    const configs = [
      { id: 'mcp1', name: 'Server1', transport: 'stdio', command: 'node', isActive: true },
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

// info AC-09: mergeRuntimeSettings 运行时设置合并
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
    expect(merged.env.EXISTING).toBe('val'); // 保留原有环境变量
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
      modelIds: { primary: 'claude-sonnet-4', opus: 'claude-opus-4', sonnet: 'claude-sonnet-4', haiku: 'claude-haiku-4' },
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

// info AC-10: toolPolicyFactsEqual 工具策略事实比较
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

// info AC-11: deriveToolPolicyFacts 从 SDK Options 推导工具策略事实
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

// info AC-12: logConnectionConfigChange 连接配置变更日志
describe('logConnectionConfigChange', () => {
  // info 测试用例 1: 首次连接记录 info 日志
  it('首次连接记录 info 日志', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { logConnectionConfigChange } = require('../agentSessionWarmup');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const logger = require('../../../../logger').aiLogger;
    const newFacts = { cwd: '/a', model: 'm', permissionMode: 'p', systemPromptPrefix: 's', maxTurns: 10 };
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
    const oldFacts = { cwd: '/a', model: 'm1', permissionMode: 'p', systemPromptPrefix: 's', maxTurns: 10 };
    const newFacts = { cwd: '/b', model: 'm2', permissionMode: 'p', systemPromptPrefix: 's', maxTurns: 10 };
    logConnectionConfigChange(oldFacts, newFacts);
    expect(logger.info).toHaveBeenCalledWith(
      expect.stringContaining('[agentSessionWarmup] 连接配置已变更'),
      expect.any(Object),
    );
  });
});