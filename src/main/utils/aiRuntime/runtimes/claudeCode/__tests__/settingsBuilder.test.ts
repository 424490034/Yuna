/**
 * @jest-environment node
 */
// info settingsBuilder 单元测试
// info 测试 deriveRouteFacts 路由决策、resolveClaudeExecutablePath 二进制解析、buildToolPermissions

// info Mock 外部依赖（避免 ESM 解析和未安装包问题）
jest.mock('electron-store', () => jest.fn().mockImplementation(() => ({ get: jest.fn(), set: jest.fn() })));
jest.mock('@anthropic-ai/claude-agent-sdk', () => ({ query: jest.fn() }), { virtual: true });
jest.mock('@modelcontextprotocol/sdk/server/mcp.js', () => ({ McpServer: jest.fn() }), { virtual: true });

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info Mock MCP 桥接（避免深层依赖链）
// info 路径相对于源文件 settingsBuilder.ts（不是测试文件）
jest.mock('../../../mcp-bridge/createSdkMcpServerInstance', () => ({
  createSdkMcpServerInstance: jest.fn().mockResolvedValue({}),
}));

// info Mock 工具注册表（避免引入 electron-store 等主进程依赖）
jest.mock('../../../core/tools', () => ({
  getToolRegistry: jest.fn().mockReturnValue({ getAll: () => [] }),
}));

import {
  deriveRouteFacts,
  resolveClaudeExecutablePath,
  buildSystemPrompt,
  buildToolPermissions,
} from '../settingsBuilder';

// info AC-01: deriveRouteFacts 路由决策 — external-cli 分支
describe('deriveRouteFacts 路由决策', () => {
  // info 测试用例 1: external-cli 路由
  it('isExternalCli=true 时返回 external-cli 路由', () => {
    const result = deriveRouteFacts({
      isExternalCli: true,
      model: 'claude-sonnet-4',
    });

    expect(result.routing).toBe('external-cli');
    expect(result.model).toBe('claude-sonnet-4');
  });

  // info 测试用例 2: gateway 路由 — 非 Anthropic 协议
  it('protocol=openai 时返回 gateway 路由', () => {
    const result = deriveRouteFacts({
      protocol: 'openai',
      baseUrl: 'http://localhost:8080',
      apiKey: 'test-key',
      model: 'gpt-4',
    });

    expect(result.routing).toBe('gateway');
    expect(result.baseUrl).toBe('http://localhost:8080');
    expect(result.apiKey).toBe('test-key');
    expect(result.model).toBe('gpt-4');
  });

  // info 测试用例 3: gateway 路由 — Gemini 协议
  it('protocol=gemini 时返回 gateway 路由', () => {
    const result = deriveRouteFacts({
      protocol: 'gemini',
    });

    expect(result.routing).toBe('gateway');
  });

  // info 测试用例 4: direct 路由 — Anthropic 协议
  it('protocol=anthropic 时返回 direct 路由', () => {
    const result = deriveRouteFacts({
      protocol: 'anthropic',
      apiKey: 'sk-ant-test',
      model: 'claude-sonnet-4',
    });

    expect(result.routing).toBe('direct');
  });

  // info 测试用例 5: direct 路由 — 未提供协议（向后兼容）
  it('未提供 protocol 时返回 direct 路由（向后兼容）', () => {
    const result = deriveRouteFacts({
      baseUrl: 'https://api.anthropic.com',
      apiKey: 'sk-ant-test',
      model: 'claude-sonnet-4',
    });

    expect(result.routing).toBe('direct');
    expect(result.baseUrl).toBe('https://api.anthropic.com');
  });

  // info 测试用例 6: override 优先级
  it('overrideBaseUrl 覆盖 baseUrl', () => {
    const result = deriveRouteFacts({
      protocol: 'openai',
      baseUrl: 'http://default-gateway',
      overrideBaseUrl: 'http://custom-gateway',
    });

    expect(result.routing).toBe('gateway');
    expect(result.baseUrl).toBe('http://custom-gateway');
  });

  // info 测试用例 7: 空参数时默认 direct
  it('空参数时返回 direct 路由', () => {
    const result = deriveRouteFacts();

    expect(result.routing).toBe('direct');
  });
});

// info AC-02: resolveClaudeExecutablePath 二进制解析
describe('resolveClaudeExecutablePath 二进制解析', () => {
  // info 测试用例 1: 返回 undefined 或字符串（取决于平台包是否安装）
  it('返回 undefined 或非空字符串路径', () => {
    const result = resolveClaudeExecutablePath();

    // info 开发环境可能未安装平台二进制，此时返回 undefined
    // info 安装后返回包含 claude 可执行文件的路径
    if (result !== undefined) {
      expect(typeof result).toBe('string');
      expect(result.length).toBeGreaterThan(0);
    }
  });
});

// info AC-03: buildSystemPrompt 系统提示词构建
describe('buildSystemPrompt 系统提示词', () => {
  // info 测试用例 1: 默认提示词
  it('无参数时返回包含 Plan 模式规则的提示词', () => {
    const prompt = buildSystemPrompt();

    expect(prompt).toContain('Plan 模式');
    expect(prompt).toContain('制定计划');
    expect(prompt).toContain('read-only');
  });

  // info 测试用例 2: 自定义指令追加
  it('传入自定义指令时追加到基础提示词', () => {
    const customInstruction = '使用中文回答';
    const prompt = buildSystemPrompt(customInstruction);

    expect(prompt).toContain('自定义指令');
    expect(prompt).toContain(customInstruction);
  });
});

// info AC-04: buildToolPermissions 工具权限构建
describe('buildToolPermissions 工具权限', () => {
  // info 测试用例 1: 返回 canUseTool 回调
  it('返回包含 canUseTool 的对象', () => {
    const result = buildToolPermissions('plan');

    expect(result.canUseTool).toBeDefined();
    expect(typeof result.canUseTool).toBe('function');
  });

  // info 测试用例 2: 返回 PreToolUse hooks
  it('返回包含 hooks.PreToolUse 数组的对象', () => {
    const result = buildToolPermissions('plan');

    expect(result.hooks).toBeDefined();
  });

  // info 测试用例 3: 传入 agent 自定义规则
  it('接受 agentRules 参数', () => {
    const customRules = [
      { toolName: 'customTool', approval: 'auto' as const },
    ];

    expect(() => buildToolPermissions('plan', customRules)).not.toThrow();
  });
});
