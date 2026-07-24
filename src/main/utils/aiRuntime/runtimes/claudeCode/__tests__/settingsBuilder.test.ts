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
    const prompt = buildSystemPrompt({ planModeInstructions: customInstruction });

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

// info AC-05: getLanguageInstruction 语言指令获取
describe('getLanguageInstruction 语言指令', () => {
  // info 测试用例 1: 中文精确匹配
  it('zh-CN 返回中文指令', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getLanguageInstruction } = require('../settingsBuilder');
    const instruction = getLanguageInstruction('zh-CN');
    expect(instruction).toContain('中文');
  });

  // info 测试用例 2: 英文精确匹配
  it('en-US 返回英文指令', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getLanguageInstruction } = require('../settingsBuilder');
    const instruction = getLanguageInstruction('en-US');
    expect(instruction).toContain('English');
  });

  // info 测试用例 3: 前缀匹配（zh 匹配 zh-CN）
  it('zh 前缀匹配返回中文指令', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getLanguageInstruction } = require('../settingsBuilder');
    const instruction = getLanguageInstruction('zh');
    expect(instruction).toContain('中文');
  });

  // info 测试用例 4: 未知语言返回 undefined
  it('未知语言返回 undefined', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getLanguageInstruction } = require('../settingsBuilder');
    const instruction = getLanguageInstruction('fr-FR');
    expect(instruction).toBeUndefined();
  });

  // info 测试用例 5: 空字符串返回 undefined
  it('空字符串返回 undefined', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { getLanguageInstruction } = require('../settingsBuilder');
    const instruction = getLanguageInstruction('');
    expect(instruction).toBeUndefined();
  });
});

// info AC-06: buildRuntimeContext 运行时上下文构建
describe('buildRuntimeContext 运行时上下文', () => {
  // info 测试用例 1: 返回包含平台信息的上下文
  it('返回包含平台信息的上下文', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { buildRuntimeContext } = require('../settingsBuilder');
    const context = buildRuntimeContext();
    expect(context).toBeDefined();
    expect(context).toContain('运行时环境');
    expect(context).toContain('平台');
  });

  // info 测试用例 2: 包含 Node.js 或平台信息
  it('包含 Node.js 路径或平台信息', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { buildRuntimeContext } = require('../settingsBuilder');
    const context = buildRuntimeContext();
    expect(context).toBeDefined();
    // info 至少包含平台信息
    expect(context).toContain(process.platform);
  });
});

// info AC-07: buildSkillWhitelist 技能白名单构建
describe('buildSkillWhitelist 技能白名单', () => {
  // info 测试用例 1: 有效技能列表返回白名单
  it('有效技能列表返回白名单', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { buildSkillWhitelist } = require('../settingsBuilder');
    const whitelist = buildSkillWhitelist(['skill1', 'skill2']);
    expect(whitelist).toEqual(['skill1', 'skill2']);
  });

  // info 测试用例 2: 空列表返回 undefined（不限制）
  it('空列表返回 undefined', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { buildSkillWhitelist } = require('../settingsBuilder');
    expect(buildSkillWhitelist([])).toBeUndefined();
  });

  // info 测试用例 3: undefined 返回 undefined
  it('undefined 返回 undefined', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { buildSkillWhitelist } = require('../settingsBuilder');
    expect(buildSkillWhitelist(undefined)).toBeUndefined();
  });

  // info 测试用例 4: 过滤空字符串和无效条目
  it('过滤空字符串和无效条目', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { buildSkillWhitelist } = require('../settingsBuilder');
    const whitelist = buildSkillWhitelist(['valid', '', '  ', undefined as unknown as string]);
    expect(whitelist).toEqual(['valid']);
  });
});

// info AC-08: workspacePathErrorMessage 工作区路径错误消息
describe('workspacePathErrorMessage 工作区路径错误消息', () => {
  // info 测试用例 1: 返回包含路径和原因的提示
  it('返回包含路径和原因的提示', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { workspacePathErrorMessage } = require('../settingsBuilder');
    const msg = workspacePathErrorMessage('/invalid/path', '路径不存在');
    expect(msg).toContain('/invalid/path');
    expect(msg).toContain('路径不存在');
  });
});

// info AC-09: isPathWithinWorkspace 路径是否在工作区内
describe('isPathWithinWorkspace 路径在工作区内', () => {
  // info 测试用例 1: 路径在工作区内返回 true
  it('路径在工作区内返回 true', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { isPathWithinWorkspace } = require('../settingsBuilder');
    // info 使用当前工作目录作为根
    const cwd = process.cwd();
    const result = isPathWithinWorkspace(cwd, cwd);
    expect(result).toBe(true);
  });

  // info 测试用例 2: 路径在工作区外返回 false
  it('路径在工作区外返回 false', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { isPathWithinWorkspace } = require('../settingsBuilder');
    // info 使用当前工作目录下的子目录作为根
    const cwd = process.cwd();
    const outsidePath = 'C:\\' + '\\..\\..\\..\\etc'; // 故意逃逸
    const result = isPathWithinWorkspace(outsidePath, cwd);
    expect(result).toBe(false);
  });
});

// info AC-10: assertSystemWorkspacePath 工作目录断言
describe('assertSystemWorkspacePath 工作目录断言', () => {
  // info 测试用例 1: 有效路径不抛出异常
  it('有效路径不抛出异常', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { assertSystemWorkspacePath } = require('../settingsBuilder');
    // info 使用当前工作目录（应该存在且非根）
    expect(() => assertSystemWorkspacePath(process.cwd())).not.toThrow();
  });

  // info 测试用例 2: 空路径抛出异常
  it('空路径抛出异常', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { assertSystemWorkspacePath } = require('../settingsBuilder');
    expect(() => assertSystemWorkspacePath('')).toThrow();
    expect(() => assertSystemWorkspacePath('   ')).toThrow();
  });

  // info 测试用例 3: 不存在的路径抛出异常
  it('不存在的路径抛出异常', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { assertSystemWorkspacePath } = require('../settingsBuilder');
    const nonExistentPath = 'C:\\__non_existent_path_12345__';
    expect(() => assertSystemWorkspacePath(nonExistentPath)).toThrow();
  });
});
