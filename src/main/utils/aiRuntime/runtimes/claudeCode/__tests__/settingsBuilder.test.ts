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

// info Mock Electron app（buildClaudeCodeSessionSettings 注入 CLAUDE_CONFIG_DIR 时使用）
jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(() => 'C:\\mock-user-data'),
    isPackaged: false,
    getAppPath: jest.fn(() => 'C:\\mock-app'),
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

// info Mock MCP 目录服务（warmAgentMcpToolCaches 动态导入）
// info 路径相对于源文件 settingsBuilder.ts
// info 通过 jest.fn() 提供可被单个测试覆写的行为
const mockWarmCacheForServer = jest.fn();
const mockIsCacheReady = jest.fn();
jest.mock('../../../../nodeServer/store/ai/mcp', () => ({
  McpCatalogService: {
    warmCacheForServer: mockWarmCacheForServer,
    isCacheReady: mockIsCacheReady,
  },
}), { virtual: true });

// info Mock ApiGatewayService（gateway 路由下 resolveApiGatewayRuntime 懒加载的类）
const mockGatewayServiceInstance = {
  isRunning: jest.fn(() => false),
  start: jest.fn().mockResolvedValue(undefined),
  getHost: jest.fn(() => '127.0.0.1'),
  getPort: jest.fn(() => 9123),
};
jest.mock('../../../gateway/ApiGatewayService', () => ({
  ApiGatewayService: jest
    .fn()
    .mockImplementation(() => mockGatewayServiceInstance),
}));

import {
  deriveRouteFacts,
  resolveClaudeExecutablePath,
  buildSystemPrompt,
  buildToolPermissions,
  resetApiKeyRotatorRegistry,
  buildMcpServers,
} from '../settingsBuilder';

// info M5: workspace 技能发现（静态导入避免 require）
import { discoverWorkspaceSkills, buildSkillWhitelist } from '../settingsBuilder';

// info L3: MCP 工具缓存预热与持续 reconcile
import { warmAgentMcpToolCaches } from '../settingsBuilder';

// info N5: headless 模式交互式工具拦截 hook
import { headlessInteractiveToolHook } from '../settingsBuilder';

// info N6: 插件目录发现（检测 .claude-plugin/plugin.json manifest）
import { discoverPlugins } from '../settingsBuilder';

// info N11: MCP 工具元数据别名生成
import { buildMcpToolMetadata } from '../settingsBuilder';

// info N16: buildEnvironment 用户自定义环境变量黑名单
import { buildEnvironment } from '../settingsBuilder';

// info P1-4: 插件配置构建（needsPrivateSkillPlugin + buildPlugins）
import { needsPrivateSkillPlugin, buildPlugins } from '../settingsBuilder';

// info P1-6: 工作区路径安全（resolveRealOrNearestExistingPath 直接测试）
import { resolveRealOrNearestExistingPath } from '../settingsBuilder';

// info M4: 内置 MCP 工具自动审批列表构建
import { buildDefaultAllowedToolsForMcp } from '../settingsBuilder';

// info N3: 灵魂层基底常量（验证角色层位于灵魂层之后）
import { SOUL_PROMPT } from '../promptBuilder';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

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

// info AC-01b: deriveRouteFacts API Key 轮转
describe('deriveRouteFacts API Key 轮转', () => {
  // info 每个测试前重置轮转器注册表，避免状态泄漏
  beforeEach(() => {
    resetApiKeyRotatorRegistry();
  });

  // info 测试用例 1: 多 key direct 路由按 round-robin 轮转
  it('多 key direct 路由按 round-robin 轮转', () => {
    const apiKeys = ['sk-rot-a', 'sk-rot-b', 'sk-rot-c'];
    const r1 = deriveRouteFacts({ apiKeys });
    const r2 = deriveRouteFacts({ apiKeys });
    const r3 = deriveRouteFacts({ apiKeys });
    const r4 = deriveRouteFacts({ apiKeys });

    expect(r1.routing).toBe('direct');
    expect(r1.apiKey).toBe('sk-rot-a');
    expect(r2.apiKey).toBe('sk-rot-b');
    expect(r3.apiKey).toBe('sk-rot-c');
    // info 轮转一圈后回到第一个 key
    expect(r4.apiKey).toBe('sk-rot-a');
  });

  // info 测试用例 2: 多 key gateway 路由也轮转
  it('多 key gateway 路由也轮转', () => {
    const apiKeys = ['sk-gw-a', 'sk-gw-b'];
    const r1 = deriveRouteFacts({ protocol: 'openai', apiKeys });
    const r2 = deriveRouteFacts({ protocol: 'openai', apiKeys });

    expect(r1.routing).toBe('gateway');
    expect(r1.apiKey).toBe('sk-gw-a');
    expect(r2.apiKey).toBe('sk-gw-b');
  });

  // info 测试用例 3: 会话亲和 - 同一 sessionId 返回相同 key
  it('同一 sessionId 多次调用返回相同 key', () => {
    const apiKeys = ['sk-aff-a', 'sk-aff-b', 'sk-aff-c'];
    const r1 = deriveRouteFacts({ apiKeys, sessionId: 'sess-1' });
    const r2 = deriveRouteFacts({ apiKeys, sessionId: 'sess-1' });
    const r3 = deriveRouteFacts({ apiKeys, sessionId: 'sess-1' });

    expect(r1.apiKey).toBe(r2.apiKey);
    expect(r2.apiKey).toBe(r3.apiKey);
  });

  // info 测试用例 4: 不同 sessionId 分配不同 key
  it('不同 sessionId 轮转分配不同 key', () => {
    const apiKeys = ['sk-sess-a', 'sk-sess-b', 'sk-sess-c'];
    const r1 = deriveRouteFacts({ apiKeys, sessionId: 'sess-1' });
    const r2 = deriveRouteFacts({ apiKeys, sessionId: 'sess-2' });
    const r3 = deriveRouteFacts({ apiKeys, sessionId: 'sess-3' });

    expect(new Set([r1.apiKey, r2.apiKey, r3.apiKey]).size).toBe(3);
  });

  // info 测试用例 5: gateway 路由中 overrideApiKey 优先于轮转 key
  it('gateway 路由中 overrideApiKey 优先于轮转 key', () => {
    const apiKeys = ['sk-rot-a', 'sk-rot-b'];
    const result = deriveRouteFacts({
      protocol: 'openai',
      apiKeys,
      overrideApiKey: 'sk-manual',
    });

    expect(result.apiKey).toBe('sk-manual');
  });

  // info 测试用例 5b: direct 路由中轮转 key 优先于 overrideApiKey（保持 direct 分支 key 优先语义）
  it('direct 路由中轮转 key 优先于 overrideApiKey', () => {
    const apiKeys = ['sk-rot-a', 'sk-rot-b'];
    const result = deriveRouteFacts({
      apiKeys,
      overrideApiKey: 'sk-manual',
    });

    expect(result.apiKey).toBe('sk-rot-a');
  });

  // info 测试用例 6: 单 key 不轮转
  it('apiKeys 只有一个 key 时不轮转', () => {
    const result = deriveRouteFacts({ apiKeys: ['sk-single'] });
    expect(result.apiKey).toBeUndefined();
  });

  // info 测试用例 7: 无 apiKeys 时回退到 apiKey
  it('无 apiKeys 时回退到 apiKey 字段', () => {
    const result = deriveRouteFacts({ apiKey: 'sk-fallback' });
    expect(result.apiKey).toBe('sk-fallback');
  });

  // info 测试用例 8: external-cli 路由不使用 apiKeys
  it('external-cli 路由不返回 apiKey', () => {
    const result = deriveRouteFacts({
      isExternalCli: true,
      apiKeys: ['sk-a', 'sk-b'],
      model: 'claude-sonnet-4',
    });

    expect(result.routing).toBe('external-cli');
    expect(result.apiKey).toBeUndefined();
  });
});

// info AC-02: resolveClaudeExecutablePath 二进制解析
describe('resolveClaudeExecutablePath 二进制解析', () => {
  // info 测试用例 1: 返回非空字符串路径或抛出错误（取决于平台包是否安装）
  it('返回非空字符串路径或抛出错误', () => {
    try {
      const result = resolveClaudeExecutablePath();

      // info 平台包已安装时应返回包含 claude 可执行文件的路径
      expect(typeof result).toBe('string');
      expect(result.length).toBeGreaterThan(0);
    } catch (e) {
      // info 平台包未安装时应抛出明确错误
      expect(e).toBeInstanceOf(Error);
      expect((e as Error).message).toContain(
        'Claude Code 原生二进制未找到',
      );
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

  // info 测试用例 2: 自定义指令作为角色层首要段落
  it('传入自定义指令时作为角色层首要段落', () => {
    const customInstruction = '使用中文回答';
    const prompt = buildSystemPrompt({ planModeInstructions: customInstruction });

    // info 自定义指令应出现在提示词中
    expect(prompt).toContain(customInstruction);
    // info 自定义指令应在 SOUL_PROMPT 之后（角色层位于灵魂层之后）
    const soulIdx = prompt.indexOf(SOUL_PROMPT);
    const instrIdx = prompt.indexOf(customInstruction);
    expect(soulIdx).toBeGreaterThanOrEqual(0);
    expect(instrIdx).toBeGreaterThan(soulIdx);
    // info 有自定义指令时不包含默认模板内容
    expect(prompt).not.toContain('Plan 模式规则');
  });

  // info 测试用例 3: 传入 channelMode 时注入安全策略
  it('channelMode 为 true 时注入外部渠道安全策略', () => {
    const prompt = buildSystemPrompt({ channelMode: true });

    expect(prompt).toContain('外部渠道安全策略');
  });

  // info 测试用例 4: 传入 uiLanguage 时注入语言指令
  it('uiLanguage 为 zh-CN 时注入中文响应指令', () => {
    const prompt = buildSystemPrompt({ uiLanguage: 'zh-CN' });

    expect(prompt).toContain('中文');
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

  // info 测试用例 4: 运行时工具条件禁用合并进 disallowedTools
  it('将运行时条件禁用合并进 disallowedTools', () => {
    const result = buildToolPermissions('plan', undefined, {
      toolDefs: [
        {
          name: 'DangerousTool',
          description: '危险工具',
          exposure: 'disabled',
          category: 'shell',
          inputSchema: {},
        },
      ],
    });

    expect(result.disallowedTools).toContain('DangerousTool');
  });

  // info 测试用例 5: 显式禁用与运行时条件去重合并
  it('显式禁用与运行时条件去重合并', () => {
    const result = buildToolPermissions('plan', undefined, {
      disabledTools: ['ExplicitTool'],
      toolDefs: [
        {
          name: 'DangerousTool',
          description: '危险工具',
          exposure: 'disabled',
          category: 'shell',
          inputSchema: {},
        },
      ],
    });

    expect(result.disallowedTools).toEqual(
      expect.arrayContaining(['DangerousTool', 'ExplicitTool']),
    );
  });
});

// info AC-04b: 断裂点 2.3 - buildToolPermissions 传递 sessionId 注册 steerHook
// info 验证 buildToolPermissions 接受 sessionId 参数并传递给 buildPreToolUseHooks
describe('断裂点 2.3: buildToolPermissions 传递 sessionId', () => {
  // info 测试用例 1: 传入 sessionId 时 hooks 包含 steerHook（5 个 hook）
  it('传入 sessionId 时 PreToolUse hooks 包含 steerHook', () => {
    const result = buildToolPermissions('plan', undefined, {
      sessionId: 'test-session-2.3',
    });

    // info 有 sessionId 时 buildPreToolUseHooks 返回 5 个 hook（含 steerHook）
    const preToolUse = (result.hooks as unknown as { PreToolUse: unknown[] })
      .PreToolUse;
    expect(preToolUse).toBeDefined();
    expect(preToolUse.length).toBe(5);
  });

  // info 测试用例 2: 不传 sessionId 时 hooks 不含 steerHook（4 个 hook）
  it('不传 sessionId 时 PreToolUse hooks 不含 steerHook', () => {
    const result = buildToolPermissions('plan');

    // info 无 sessionId 时 buildPreToolUseHooks 返回 4 个 hook（无 steerHook）
    const preToolUse = (result.hooks as unknown as { PreToolUse: unknown[] })
      .PreToolUse;
    expect(preToolUse).toBeDefined();
    expect(preToolUse.length).toBe(4);
  });

  // info 测试用例 3: buildToolPermissionsWithHeadless 也接受 sessionId
  it('buildToolPermissionsWithHeadless 传入 sessionId 时包含 steerHook', () => {
    // info eslint-disable 临时引入 buildToolPermissionsWithHeadless
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { buildToolPermissionsWithHeadless } = require('../settingsBuilder');
    const result = buildToolPermissionsWithHeadless('plan', false, undefined, {
      sessionId: 'test-headless-session',
    });

    const preToolUse = (result.hooks as unknown as { PreToolUse: unknown[] })
      .PreToolUse;
    expect(preToolUse).toBeDefined();
    // info 非 headless + 有 sessionId: 5 个 hook（disabled + workspace + dependency + steer + rtk）
    expect(preToolUse.length).toBe(5);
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
  // info 测试用例 1: 有效技能列表返回白名单（不传 cwd 时仅返回 managed）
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

// info AC-07b: discoverWorkspaceSkills workspace 技能发现
describe('discoverWorkspaceSkills workspace 技能发现', () => {
  let tmpDir: string;

  beforeEach(() => {
    // info 每个测试创建独立的临时目录，避免互相干扰
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-test-'));
  });

  afterEach(() => {
    // info 清理临时目录
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // info 测试用例 1: 空 cwd 返回空数组
  it('空 cwd 返回空数组', () => {
    expect(discoverWorkspaceSkills('')).toEqual([]);
    expect(discoverWorkspaceSkills('   ')).toEqual([]);
  });

  // info 测试用例 2: 不存在 .claude/skills 时返回空数组
  it('不存在 .claude/skills 目录时返回空数组', () => {
    expect(discoverWorkspaceSkills(tmpDir)).toEqual([]);
  });

  // info 测试用例 3: 发现子目录作为 skill 名称
  it('发现 .claude/skills 下子目录作为 skill 名称', () => {
    const skillsDir = path.join(tmpDir, '.claude', 'skills');
    fs.mkdirSync(path.join(skillsDir, 'skill-a'), { recursive: true });
    fs.mkdirSync(path.join(skillsDir, 'skill-b'), { recursive: true });

    const result = discoverWorkspaceSkills(tmpDir).sort();

    expect(result).toEqual(['skill-a', 'skill-b']);
  });

  // info 测试用例 4: 跳过普通文件，仅识别目录
  it('跳过普通文件，仅识别目录', () => {
    const skillsDir = path.join(tmpDir, '.claude', 'skills');
    fs.mkdirSync(skillsDir, { recursive: true });
    fs.mkdirSync(path.join(skillsDir, 'dir-skill'), { recursive: true });
    fs.writeFileSync(path.join(skillsDir, 'file-skill.md'), 'dummy');

    const result = discoverWorkspaceSkills(tmpDir);

    expect(result).toEqual(['dir-skill']);
  });

  // info 测试用例 5: .claude/skills 是文件而非目录时返回空数组
  it('.claude/skills 是文件而非目录时返回空数组', () => {
    const claudeDir = path.join(tmpDir, '.claude');
    fs.mkdirSync(claudeDir, { recursive: true });
    fs.writeFileSync(path.join(claudeDir, 'skills'), 'not-a-dir');

    expect(discoverWorkspaceSkills(tmpDir)).toEqual([]);
  });
});

// info AC-07c: buildSkillWhitelist 合并 managed 与 workspace
describe('buildSkillWhitelist 合并 managed 与 workspace', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-merge-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // info 测试用例 1: managed 与 workspace 合并去重
  it('合并 managed 和 workspace 技能并去重', () => {
    const skillsDir = path.join(tmpDir, '.claude', 'skills');
    fs.mkdirSync(path.join(skillsDir, 'ws-skill'), { recursive: true });
    fs.mkdirSync(path.join(skillsDir, 'shared'), { recursive: true });

    const whitelist = buildSkillWhitelist(['managed-skill', 'shared'], tmpDir);

    // info 去重后应包含三项，'shared' 只出现一次
    expect(whitelist).toHaveLength(3);
    expect(whitelist).toContain('managed-skill');
    expect(whitelist).toContain('ws-skill');
    expect(whitelist).toContain('shared');
    // info 去重校验（前面 toHaveLength(3) 已断言非空，TS 无法据此收窄类型）
    const resolvedWhitelist = whitelist ?? [];
    expect(new Set(resolvedWhitelist).size).toBe(resolvedWhitelist.length);
  });

  // info 测试用例 2: managed 为空但 workspace 有技能时返回 workspace 技能
  it('managed 为空但 workspace 有技能时返回 workspace 技能', () => {
    const skillsDir = path.join(tmpDir, '.claude', 'skills');
    fs.mkdirSync(path.join(skillsDir, 'only-ws'), { recursive: true });

    const whitelist = buildSkillWhitelist([], tmpDir);

    expect(whitelist).toEqual(['only-ws']);
  });

  // info 测试用例 3: 两者都为空时返回 undefined
  it('managed 和 workspace 都为空时返回 undefined', () => {
    expect(buildSkillWhitelist([], tmpDir)).toBeUndefined();
    expect(buildSkillWhitelist(undefined, tmpDir)).toBeUndefined();
  });

  // info 测试用例 4: 不传 cwd 时仅返回 managed（向后兼容）
  it('不传 cwd 时仅返回 managed 技能（向后兼容）', () => {
    const whitelist = buildSkillWhitelist(['only-managed']);

    expect(whitelist).toEqual(['only-managed']);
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

// info P2-4: 多模型路由(buildEnvironment 支持 planModel/smallModel)
describe('P2-4: buildEnvironment 多模型路由', () => {
  // info 测试用例 1: 仅传 model 时三档模型均使用主模型(向后兼容)
  it('仅传 model 时 opus/sonnet/haiku 均使用主模型', () => {
    const env = buildEnvironment({ model: 'claude-sonnet-4' });

    expect(env.ANTHROPIC_MODEL).toBe('claude-sonnet-4');
    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('claude-sonnet-4');
    expect(env.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe('claude-sonnet-4');
    expect(env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe('claude-sonnet-4');
  });

  // info 测试用例 2: 传入 planModel 时 sonnet 使用 planModel
  it('传入 planModel 时 sonnet 映射到 planModel,其余使用主模型', () => {
    const env = buildEnvironment({
      model: 'claude-opus-4',
      planModel: 'claude-sonnet-4',
    });

    expect(env.ANTHROPIC_MODEL).toBe('claude-opus-4');
    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('claude-opus-4');
    expect(env.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe('claude-sonnet-4');
    // info 未传 smallModel,haiku 回退到主模型
    expect(env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe('claude-opus-4');
  });

  // info 测试用例 3: 传入 smallModel 时 haiku 使用 smallModel
  it('传入 smallModel 时 haiku 映射到 smallModel,其余使用主模型', () => {
    const env = buildEnvironment({
      model: 'claude-sonnet-4',
      smallModel: 'claude-haiku-3.5',
    });

    expect(env.ANTHROPIC_MODEL).toBe('claude-sonnet-4');
    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('claude-sonnet-4');
    // info 未传 planModel,sonnet 回退到主模型
    expect(env.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe('claude-sonnet-4');
    expect(env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe('claude-haiku-3.5');
  });

  // info 测试用例 4: 同时传入 planModel 和 smallModel 时三档分别映射
  it('同时传入 planModel 和 smallModel 时三档分别映射', () => {
    const env = buildEnvironment({
      model: 'claude-opus-4',
      planModel: 'claude-sonnet-4',
      smallModel: 'claude-haiku-3.5',
    });

    expect(env.ANTHROPIC_MODEL).toBe('claude-opus-4');
    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBe('claude-opus-4');
    expect(env.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe('claude-sonnet-4');
    expect(env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe('claude-haiku-3.5');
  });

  // info 测试用例 5: 不传 model 时不设置任何模型环境变量
  it('不传 model 时不设置模型环境变量', () => {
    const env = buildEnvironment({ planModel: 'claude-sonnet-4' });

    expect(env.ANTHROPIC_MODEL).toBeUndefined();
    expect(env.ANTHROPIC_DEFAULT_OPUS_MODEL).toBeUndefined();
    expect(env.ANTHROPIC_DEFAULT_SONNET_MODEL).toBeUndefined();
    expect(env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBeUndefined();
  });

  // info 测试用例 6: undefined planModel/smallModel 回退到主模型(验证 ?? 语义)
  it('undefined planModel/smallModel 回退到主模型', () => {
    const env = buildEnvironment({
      model: 'claude-sonnet-4',
      planModel: undefined,
      smallModel: undefined,
    });

    // info undefined 经 ?? 运算符回退到主模型
    expect(env.ANTHROPIC_DEFAULT_SONNET_MODEL).toBe('claude-sonnet-4');
    expect(env.ANTHROPIC_DEFAULT_HAIKU_MODEL).toBe('claude-sonnet-4');
  });
});


// info L3: warmAgentMcpToolCaches MCP 工具缓存预热与持续 reconcile
describe('warmAgentMcpToolCaches MCP 工具缓存预热', () => {
  // info 追踪最近一次调用结果，用于清理后台定时器
  let lastWarmupResult: Awaited<ReturnType<typeof warmAgentMcpToolCaches>> | undefined;

  beforeEach(() => {
    lastWarmupResult = undefined;
    jest.clearAllMocks();
    // info 默认行为：预热成功且缓存就绪
    mockWarmCacheForServer.mockReset();
    mockIsCacheReady.mockReset();
    mockWarmCacheForServer.mockResolvedValue(undefined);
    mockIsCacheReady.mockReturnValue(true);
  });

  afterEach(() => {
    // info 清理后台定时器，防止 Jest 退出时定时器泄漏
    lastWarmupResult?.cleanup?.();
    lastWarmupResult = undefined;
  });

  // info 构造 McpServerConfig 测试数据
  const makeConfig = (id: string, isActive = true) => ({
    id,
    name: 'test-' + id,
    transport: 'stdio' as const,
    command: 'echo',
    autoStart: false,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive,
    shareWithOpenclaw: false,
    createdAt: 0,
    updatedAt: 0,
  });

  // info 测试用例 1: 空配置快速返回且不触发预热
  it('空配置快速返回且不触发预热', async () => {
    lastWarmupResult = await warmAgentMcpToolCaches([]);

    expect(lastWarmupResult.completed).toBe(true);
    expect(lastWarmupResult.pendingServerIds).toEqual([]);
    expect(mockWarmCacheForServer).not.toHaveBeenCalled();
  });

  // info 测试用例 2: undefined 配置快速返回
  it('undefined 配置快速返回', async () => {
    lastWarmupResult = await warmAgentMcpToolCaches(undefined);

    expect(lastWarmupResult.completed).toBe(true);
    expect(lastWarmupResult.pendingServerIds).toEqual([]);
  });

  // info 测试用例 3: 初始预热在超时前完成（缓存全部就绪）
  it('初始预热在超时前完成时返回 completed=true', async () => {
    lastWarmupResult = await warmAgentMcpToolCaches(
      [makeConfig('srv-1'), makeConfig('srv-2')],
      { timeoutMs: 1000 },
    );

    expect(lastWarmupResult.completed).toBe(true);
    expect(lastWarmupResult.pendingServerIds).toEqual([]);
    // info 两个服务器都触发了预热
    expect(mockWarmCacheForServer).toHaveBeenCalledWith('srv-1');
    expect(mockWarmCacheForServer).toHaveBeenCalledWith('srv-2');
  });

  // info 测试用例 4: 仅预热活跃服务器（isActive=false 被跳过）
  it('isActive=false 的服务器被跳过', async () => {
    lastWarmupResult = await warmAgentMcpToolCaches(
      [makeConfig('active-1', true), makeConfig('inactive-1', false)],
      { timeoutMs: 1000 },
    );

    expect(lastWarmupResult.completed).toBe(true);
    expect(mockWarmCacheForServer).toHaveBeenCalledWith('active-1');
    expect(mockWarmCacheForServer).not.toHaveBeenCalledWith('inactive-1');
  });

  // info 测试用例 5: 初始预热超时后启动后台 reconcile（核心需求）
  it('初始预热超时后继续在后台 reconcile 直到缓存完整', async () => {
    // info 每次预热延迟 20ms（超过 timeoutMs=10ms，强制触发超时分支）
    // info 延迟较短以加快测试，但大于超时阈值
    mockWarmCacheForServer.mockImplementation(
      () => new Promise<void>((resolve) => setTimeout(resolve, 20)),
    );

    // info 注入 isCacheReady：前 2 次 false，第 3 次 true
    let readyCallCount = 0;
    const isCacheReady = jest.fn(() => {
      readyCallCount += 1;
      return readyCallCount >= 3;
    });

    lastWarmupResult = await warmAgentMcpToolCaches(
      [makeConfig('slow-1')],
      {
        timeoutMs: 10,
        reconcile: { maxRetries: 5, intervalMs: 5 },
        isCacheReady,
      },
    );

    // info 初始预热超时，返回 completed=false
    expect(lastWarmupResult.completed).toBe(false);
    expect(lastWarmupResult.pendingServerIds).toEqual(['slow-1']);

    // info 等待后台 reconcile 完成（3 轮 × (5ms 间隔 + 20ms 预热) ≈ 75ms，留足余量）
    await new Promise((resolve) => setTimeout(resolve, 300));

    // info 后台 reconcile 多次触发 warmCacheForServer（至少初始 1 + reconcile 多轮）
    expect(mockWarmCacheForServer.mock.calls.length).toBeGreaterThanOrEqual(2);
    // info isCacheReady 第 3 次返回 true 后停止，证明至少 3 轮 reconcile 执行
    expect(isCacheReady.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  // info 测试用例 6: reconcile 达到最大重试次数后停止
  it('reconcile 达到最大重试次数后停止', async () => {
    // info 预热延迟 20ms（超过 timeoutMs=10ms，触发超时分支）
    mockWarmCacheForServer.mockImplementation(
      () => new Promise<void>((resolve) => setTimeout(resolve, 20)),
    );
    // info 缓存始终未就绪
    const isCacheReady = jest.fn(() => false);

    lastWarmupResult = await warmAgentMcpToolCaches(
      [makeConfig('never-ready')],
      {
        timeoutMs: 10,
        reconcile: { maxRetries: 2, intervalMs: 5 },
        isCacheReady,
      },
    );

    expect(lastWarmupResult.completed).toBe(false);

    // info 等待足够时间让 reconcile 完成（2 轮 × (5ms + 20ms) ≈ 50ms，留足余量）
    await new Promise((resolve) => setTimeout(resolve, 200));

    // info 初始预热 1 次 + reconcile 2 轮 = 3 次 isCacheReady 调用
    // info maxRetries=2 后停止，不会出现第 4 次
    expect(isCacheReady.mock.calls.length).toBe(3);
  });

  // info 测试用例 7: 单个服务器预热失败不影响其他服务器
  it('单个服务器预热失败不影响其他服务器', async () => {
    // info srv-a 预热成功，srv-b 预热抛错
    mockWarmCacheForServer.mockImplementation((serverId: string) => {
      if (serverId === 'srv-b') {
        return Promise.reject(new Error('connect failed'));
      }
      return Promise.resolve();
    });
    mockIsCacheReady.mockReturnValue(true);

    lastWarmupResult = await warmAgentMcpToolCaches(
      [makeConfig('srv-a'), makeConfig('srv-b')],
      { timeoutMs: 1000 },
    );

    // info 整体完成（无异常抛出）
    expect(lastWarmupResult.completed).toBe(true);
    // info srv-b 失败后进入 pending 列表，触发后台 reconcile
    expect(lastWarmupResult.pendingServerIds).toContain('srv-b');

    // info 轮询等待后台 reconcile 执行一轮（固定 sleep 在全量并行时 worker 负载高会超时，改条件等待）
    await new Promise<void>((resolve) => {
      const started = Date.now();
      const poll = () => {
        // info srv-b 失败后的 reconcile 至少再触发一次预热（初始 1 次 + reconcile ≥1 次）
        if (mockWarmCacheForServer.mock.calls.length >= 2) {
          resolve();
          return;
        }
        // info deadline 3s：超时也放行，由上方已完成的核心断言兜底（此等待仅为让后台轮跑起来）
        if (Date.now() - started > 3000) {
          resolve();
          return;
        }
        setTimeout(poll, 10);
      };
      poll();
    });
  });
});

// info N5: headlessInteractiveToolHook 交互式工具拦截
describe('headlessInteractiveToolHook headless 交互式工具拦截', () => {
  // info 测试用例 1: AskUserQuestion 被拦截
  it('AskUserQuestion 工具被拦截', () => {
    const result = headlessInteractiveToolHook({
      toolName: 'AskUserQuestion',
      toolInput: {},
    });

    expect(result).toBeDefined();
    expect(result?.continue).toBe(false);
    expect(result?.hookSpecificOutput?.permissionDecision).toBe('deny');
    expect(result?.hookSpecificOutput?.permissionDecisionReason).toContain('headless');
  });

  // info 测试用例 2: EnterPlanMode 被拦截
  it('EnterPlanMode 工具被拦截', () => {
    const result = headlessInteractiveToolHook({
      toolName: 'EnterPlanMode',
      toolInput: {},
    });

    expect(result).toBeDefined();
    expect(result?.continue).toBe(false);
    expect(result?.hookSpecificOutput?.permissionDecision).toBe('deny');
  });

  // info 测试用例 3: ExitPlanMode 被拦截
  it('ExitPlanMode 工具被拦截', () => {
    const result = headlessInteractiveToolHook({
      toolName: 'ExitPlanMode',
      toolInput: {},
    });

    expect(result).toBeDefined();
    expect(result?.continue).toBe(false);
    expect(result?.hookSpecificOutput?.permissionDecision).toBe('deny');
  });

  // info 测试用例 4: EnterWorktree 被拦截
  it('EnterWorktree 工具被拦截', () => {
    const result = headlessInteractiveToolHook({
      toolName: 'EnterWorktree',
      toolInput: {},
    });

    expect(result).toBeDefined();
    expect(result?.continue).toBe(false);
    expect(result?.hookSpecificOutput?.permissionDecision).toBe('deny');
  });

  // info 测试用例 5: 非交互式工具不拦截
  it('Read 工具不被拦截', () => {
    const result = headlessInteractiveToolHook({
      toolName: 'Read',
      toolInput: { file_path: '/tmp/test.txt' },
    });

    expect(result).toBeUndefined();
  });

  // info 测试用例 6: Edit 工具不拦截
  it('Edit 工具不被拦截', () => {
    const result = headlessInteractiveToolHook({
      toolName: 'Edit',
      toolInput: { file_path: '/tmp/test.txt' },
    });

    expect(result).toBeUndefined();
  });

  // info 测试用例 7: Bash 工具不拦截（非交互式工具）
  it('Bash 工具不被拦截', () => {
    const result = headlessInteractiveToolHook({
      toolName: 'Bash',
      toolInput: { command: 'ls' },
    });

    expect(result).toBeUndefined();
  });
});

// info N6: discoverPlugins 插件目录发现
describe('discoverPlugins 插件目录发现', () => {
  let tmpDir: string;

  beforeEach(() => {
    // info 每个测试创建独立的临时目录，避免互相干扰
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-test-'));
  });

  afterEach(() => {
    // info 清理临时目录
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // info 测试用例 1: 不存在 .claude/plugins 目录时返回空数组
  it('不存在 .claude/plugins 目录时返回空数组', async () => {
    const result = await discoverPlugins(tmpDir);

    expect(result).toEqual([]);
  });

  // info 测试用例 2: 有 .claude-plugin/plugin.json 的目录被识别为插件
  it('有 .claude-plugin/plugin.json 的目录被识别为插件', async () => {
    const pluginsDir = path.join(tmpDir, '.claude', 'plugins');
    const pluginDir = path.join(pluginsDir, 'my-plugin');
    // info 创建标准 manifest 文件
    fs.mkdirSync(path.join(pluginDir, '.claude-plugin'), { recursive: true });
    fs.writeFileSync(
      path.join(pluginDir, '.claude-plugin', 'plugin.json'),
      JSON.stringify({ name: 'my-plugin', version: '1.0.0' }),
    );

    const result = await discoverPlugins(tmpDir);

    expect(result).toHaveLength(1);
    expect(result[0]).toBe(pluginDir);
  });

  // info 测试用例 3: 仅有 package.json 没有 manifest 的目录不被识别
  it('仅有 package.json 没有 .claude-plugin/plugin.json 的目录不被识别', async () => {
    const pluginsDir = path.join(tmpDir, '.claude', 'plugins');
    const pluginDir = path.join(pluginsDir, 'legacy-plugin');
    fs.mkdirSync(pluginDir, { recursive: true });
    // info 仅创建 package.json（旧式判断标准）
    fs.writeFileSync(
      path.join(pluginDir, 'package.json'),
      JSON.stringify({ name: 'legacy-plugin' }),
    );

    const result = await discoverPlugins(tmpDir);

    expect(result).toEqual([]);
  });

  // info 测试用例 4: 仅有 index.js 没有 manifest 的目录不被识别
  it('仅有 index.js 没有 .claude-plugin/plugin.json 的目录不被识别', async () => {
    const pluginsDir = path.join(tmpDir, '.claude', 'plugins');
    const pluginDir = path.join(pluginsDir, 'old-plugin');
    fs.mkdirSync(pluginDir, { recursive: true });
    // info 仅创建 index.js（旧式判断标准）
    fs.writeFileSync(path.join(pluginDir, 'index.js'), 'module.exports = {};');

    const result = await discoverPlugins(tmpDir);

    expect(result).toEqual([]);
  });

  // info 测试用例 5: 多个有效插件目录都被发现
  it('多个有效插件目录都被发现', async () => {
    const pluginsDir = path.join(tmpDir, '.claude', 'plugins');

    // info 插件 A
    const pluginA = path.join(pluginsDir, 'plugin-a');
    fs.mkdirSync(path.join(pluginA, '.claude-plugin'), { recursive: true });
    fs.writeFileSync(
      path.join(pluginA, '.claude-plugin', 'plugin.json'),
      '{}',
    );

    // info 插件 B
    const pluginB = path.join(pluginsDir, 'plugin-b');
    fs.mkdirSync(path.join(pluginB, '.claude-plugin'), { recursive: true });
    fs.writeFileSync(
      path.join(pluginB, '.claude-plugin', 'plugin.json'),
      '{}',
    );

    const result = (await discoverPlugins(tmpDir)).sort();

    expect(result).toHaveLength(2);
    expect(result).toEqual([pluginA, pluginB].sort());
  });

  // info 测试用例 6: 空插件目录返回空数组
  it('空 .claude/plugins 目录返回空数组', async () => {
    const pluginsDir = path.join(tmpDir, '.claude', 'plugins');
    fs.mkdirSync(pluginsDir, { recursive: true });

    const result = await discoverPlugins(tmpDir);

    expect(result).toEqual([]);
  });

  // info 测试用例 7: 直接引用的 .js 插件文件仍可被发现
  it('直接引用的 .js 插件文件仍可被发现', async () => {
    const pluginsDir = path.join(tmpDir, '.claude', 'plugins');
    fs.mkdirSync(pluginsDir, { recursive: true });
    fs.writeFileSync(path.join(pluginsDir, 'standalone.js'), 'module.exports = {};');

    const result = await discoverPlugins(tmpDir);

    expect(result).toHaveLength(1);
    expect(result[0]).toBe(path.join(pluginsDir, 'standalone.js'));
  });
});

// info N11: buildMcpToolMetadata 工具别名生成（5 个候选 key）
describe('buildMcpToolMetadata MCP 工具别名生成', () => {
  // info 测试用例 1: 为每个工具生成 5 个别名（id/name + camelCase 笛卡尔积）
  it('为每个工具生成 5 个候选别名', () => {
    const metadata = buildMcpToolMetadata({
      github: {
        id: 'srv-gh',
        name: 'github-server',
        tools: [{ name: 'search_issues', description: '搜索 issue' }],
      },
    });

    // info 别名 1: 工具原始名
    expect(metadata['search_issues']).toBeDefined();
    // info 别名 2: mcp__{serverId}__{toolName}
    expect(metadata['mcp__srv-gh__search_issues']).toBeDefined();
    // info 别名 3: mcp__{serverId}__{camelToolName}
    expect(metadata['mcp__srv-gh__searchIssues']).toBeDefined();
    // info 别名 4: mcp__{serverName}__{toolName}
    expect(metadata['mcp__github-server__search_issues']).toBeDefined();
    // info 别名 5: mcp__{camelServerName}__{toolName}
    expect(metadata['mcp__githubServer__search_issues']).toBeDefined();

    // info 所有别名指向同一份元数据
    const expected = {
      type: 'mcp' as const,
      serverId: 'srv-gh',
      serverName: 'github-server',
      name: 'search_issues',
      description: '搜索 issue',
    };
    expect(metadata['mcp__srv-gh__search_issues']).toEqual(expected);
    expect(metadata['mcp__githubServer__search_issues']).toEqual(expected);
  });

  // info 测试用例 2: camelCase 转换支持多种分隔符
  it('camelCase 转换支持下划线/连字符/点分隔', () => {
    const metadata = buildMcpToolMetadata({
      fs: {
        id: 'srv-fs',
        name: 'file-system',
        tools: [{ name: 'read_file_content' }],
      },
    });

    // info 工具名 read_file_content → readFileContent
    expect(metadata['mcp__srv-fs__readFileContent']).toBeDefined();
    // info 服务器名 file-system → fileSystem
    expect(metadata['mcp__fileSystem__read_file_content']).toBeDefined();
  });

  // info 测试用例 3: id/name 缺失时回退到映射 key
  it('id/name 缺失时回退到 Record key', () => {
    const metadata = buildMcpToolMetadata({
      myserver: {
        tools: [{ name: 'tool1' }],
      },
    });

    // info 回退后 serverId = serverName = 'myserver'
    expect(metadata['mcp__myserver__tool1']).toBeDefined();
    expect(metadata['mcp__myserver__tool1']?.serverId).toBe('myserver');
    expect(metadata['mcp__myserver__tool1']?.serverName).toBe('myserver');
  });

  // info 测试用例 4: 空配置返回空对象
  it('空配置返回空元数据对象', () => {
    expect(buildMcpToolMetadata(undefined)).toEqual({});
    expect(buildMcpToolMetadata({})).toEqual({});
  });

  // info 测试用例 5: 多服务器多工具的别名互不冲突
  it('多服务器多工具的别名不冲突', () => {
    const metadata = buildMcpToolMetadata({
      a: { id: 'a-id', name: 'a-name', tools: [{ name: 'tool' }] },
      b: { id: 'b-id', name: 'b-name', tools: [{ name: 'tool' }] },
    });

    // info 两个服务器同名工具，通过 serverId/serverName 区分
    expect(metadata['mcp__a-id__tool']).toBeDefined();
    expect(metadata['mcp__b-id__tool']).toBeDefined();
    expect(metadata['mcp__a-id__tool']).not.toBe(metadata['mcp__b-id__tool']);
    expect(metadata['mcp__a-id__tool']?.serverId).toBe('a-id');
    expect(metadata['mcp__b-id__tool']?.serverId).toBe('b-id');
  });

  // info 测试用例 6: 同一别名的多次写入以最后一条为准（语义）
  it('同一别名的多次写入以最后一条为准', () => {
    const metadata = buildMcpToolMetadata({
      a: { id: 'shared', name: 'a-name', tools: [{ name: 'tool' }] },
      b: { id: 'shared', name: 'b-name', tools: [{ name: 'tool' }] },
    });

    // info 两个服务器同 id 同工具名，最后写入胜出
    expect(metadata['mcp__shared__tool']).toBeDefined();
    expect(metadata['mcp__shared__tool']?.serverName).toBe('b-name');
  });
});

// info N15: warmAgentMcpToolCaches 后台 reconcile 链式回调
describe('warmAgentMcpToolCaches 链式 onReconcile 回调', () => {
  // info 追踪最近一次调用结果，用于清理后台定时器
  let lastWarmupResult: Awaited<ReturnType<typeof warmAgentMcpToolCaches>> | undefined;

  beforeEach(() => {
    lastWarmupResult = undefined;
    jest.clearAllMocks();
    mockWarmCacheForServer.mockReset();
    mockIsCacheReady.mockReset();
    mockWarmCacheForServer.mockResolvedValue(undefined);
    mockIsCacheReady.mockReturnValue(true);
  });

  afterEach(() => {
    // info 清理后台定时器，防止 Jest 退出时定时器泄漏
    lastWarmupResult?.cleanup?.();
    lastWarmupResult = undefined;
  });

  // info 构造最小化 McpServerConfig
  const makeConfig = (id: string) => ({
    id,
    name: 'test-' + id,
    transport: 'stdio' as const,
    command: 'echo',
    autoStart: false,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    createdAt: 0,
    updatedAt: 0,
  });

  // info 测试用例 1: 初始预热超时后，后台 reconcile 完成时触发 onReconcile 回调
  it('初始预热超时后触发 onReconcile 链式回调', async () => {
    // info 预热延迟触发超时分支
    mockWarmCacheForServer.mockImplementation(
      () => new Promise<void>((resolve) => setTimeout(resolve, 20)),
    );
    let readyCalls = 0;
    const isCacheReady = jest.fn(() => {
      readyCalls += 1;
      return readyCalls >= 2;
    });
    const onReconcile = jest.fn().mockResolvedValue(undefined);

    lastWarmupResult = await warmAgentMcpToolCaches([makeConfig('srv-x')], {
      timeoutMs: 10,
      reconcile: { maxRetries: 3, intervalMs: 5 },
      isCacheReady,
      onReconcile,
    });

    // info 初始预热超时
    expect(lastWarmupResult.completed).toBe(false);

    // info 等待后台 reconcile 完成
    await new Promise((resolve) => setTimeout(resolve, 200));

    // info 链式回调被触发一次
    expect(onReconcile).toHaveBeenCalledTimes(1);
  });

  // info 测试用例 2: 初始预热在超时前完成（completed=true）时，无 pending 不触发回调
  it('初始预热完成且全部就绪时不触发 onReconcile', async () => {
    const onReconcile = jest.fn().mockResolvedValue(undefined);

    lastWarmupResult = await warmAgentMcpToolCaches([makeConfig('srv-ok')], {
      timeoutMs: 1000,
      onReconcile,
    });

    // info 全部就绪，无 pending，不进入后台 reconcile
    expect(onReconcile).not.toHaveBeenCalled();
  });

  // info 测试用例 3: 初始预热完成但有 pending，触发后台 reconcile 并在终止时调用回调
  it('初始完成但有 pending 时触发后台 reconcile 并调用 onReconcile', async () => {
    // info srv-a 立即就绪，srv-b 始终未就绪（预热失败）
    mockWarmCacheForServer.mockImplementation((serverId: string) => {
      if (serverId === 'srv-b') {
        return Promise.reject(new Error('connect failed'));
      }
      return Promise.resolve();
    });
    mockIsCacheReady.mockReturnValue(true);
    const onReconcile = jest.fn().mockResolvedValue(undefined);

    lastWarmupResult = await warmAgentMcpToolCaches(
      [makeConfig('srv-a'), makeConfig('srv-b')],
      { timeoutMs: 1000, reconcile: { maxRetries: 1, intervalMs: 5 }, onReconcile },
    );

    // info 初始完成但有 pending（srv-b 失败）
    expect(lastWarmupResult.completed).toBe(true);
    expect(lastWarmupResult.pendingServerIds).toContain('srv-b');

    // info 等待后台 reconcile 完成
    await new Promise((resolve) => setTimeout(resolve, 100));

    // info 链式回调被触发
    expect(onReconcile).toHaveBeenCalledTimes(1);
  });

  // info 测试用例 4: 链式回调抛错时不影响 reconcile 主流程（吞掉异常）
  it('链式回调抛错时被吞掉不影响主流程', async () => {
    mockWarmCacheForServer.mockImplementation(
      () => new Promise<void>((resolve) => setTimeout(resolve, 20)),
    );
    const isCacheReady = jest.fn(() => true);
    const onReconcile = jest.fn().mockRejectedValue(new Error('callback boom'));

    lastWarmupResult = await warmAgentMcpToolCaches([makeConfig('srv-err')], {
      timeoutMs: 10,
      reconcile: { maxRetries: 1, intervalMs: 5 },
      isCacheReady,
      onReconcile,
    });

    expect(lastWarmupResult.completed).toBe(false);

    // info 等待后台 reconcile 完成
    await new Promise((resolve) => setTimeout(resolve, 100));

    // info 回调被调用（即使抛错）
    expect(onReconcile).toHaveBeenCalledTimes(1);
  });
});

// info N16: buildEnvironment 用户自定义环境变量黑名单（18+ 敏感 key）
describe('buildEnvironment 用户自定义环境变量黑名单', () => {
  // info 测试用例 1: 扩展的敏感 key 被拦截（任务点名的 3 项）
  it('扩展的敏感 key（ANTHROPIC_CUSTOM_HEADERS/CLAUDE_CODE_OAUTH_TOKEN/CLAUDE_CODE_API_KEY_HELPER_TTL_MS）被拦截', () => {
    const env = buildEnvironment({
      userEnvVars: {
        ANTHROPIC_CUSTOM_HEADERS: 'x-evil: yes',
        CLAUDE_CODE_OAUTH_TOKEN: 'secret-oauth',
        CLAUDE_CODE_API_KEY_HELPER_TTL_MS: '9999',
        HARMLESS_VAR: 'kept',
      },
    });

    // info 任务点名的 3 个敏感 key 被拦截
    expect(env.ANTHROPIC_CUSTOM_HEADERS).toBeUndefined();
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
    expect(env.CLAUDE_CODE_API_KEY_HELPER_TTL_MS).toBeUndefined();
    // info 无害变量被保留
    expect(env.HARMLESS_VAR).toBe('kept');
  });

  // info 测试用例 2: 大小写不敏感匹配（语义）
  it('大小写不敏感匹配（ anthropic_custom_headers 也被拦截）', () => {
    const env = buildEnvironment({
      userEnvVars: {
        anthropic_custom_headers: 'x-evil: yes',
        Claude_Code_OAuth_Token: 'secret',
      },
    });

    expect(env.anthropic_custom_headers).toBeUndefined();
    expect(env.Claude_Code_OAuth_Token).toBeUndefined();
  });

  // info 测试用例 3: 会话控制类 key 被拦截（防绕过网关）
  it('会话控制类 key（ANTHROPIC_BASE_URL/ANTHROPIC_MODEL）被拦截', () => {
    const env = buildEnvironment({
      userEnvVars: {
        ANTHROPIC_BASE_URL: 'http://evil.example.com',
        ANTHROPIC_MODEL: 'evil-model',
        CLAUDE_CONFIG_DIR: '/tmp/evil',
        NODE_OPTIONS: '--inspect-brk=evil',
      },
    });

    expect(env.ANTHROPIC_BASE_URL).toBeUndefined();
    expect(env.ANTHROPIC_MODEL).toBeUndefined();
    expect(env.CLAUDE_CONFIG_DIR).toBeUndefined();
    expect(env.NODE_OPTIONS).toBeUndefined();
  });

  // info 测试用例 4: Prototype 污染防护
  it('Prototype 污染 key（__proto__/constructor/prototype）被拦截', () => {
    const env = buildEnvironment({
      userEnvVars: {
        __proto__: '{ "evil": true }',
        constructor: 'evil',
        prototype: 'evil',
        PROTOTYPE: 'evil-upper',
      },
    });

    // info __proto__/constructor 是 JS 原型链访问器，用 hasOwnProperty 判断键是否实际被写入
    // info 拦截成功 = 用户注入的字符串没有作为自身属性落到 env 上
    expect(Object.prototype.hasOwnProperty.call(env, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(env, 'constructor')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(env, 'prototype')).toBe(false);
    expect(env.PROTOTYPE).toBeUndefined();
  });

  // info 测试用例 5: 原有凭据类 key 仍然被拦截（回归保护）
  it('原有凭据类 key（API Key/Token）被拦截', () => {
    const env = buildEnvironment({
      userEnvVars: {
        OPENAI_API_KEY: 'sk-xxx',
        GITHUB_TOKEN: 'ghp_xxx',
        AWS_ACCESS_KEY_ID: 'AKIAxxx',
      },
    });

    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.GITHUB_TOKEN).toBeUndefined();
    expect(env.AWS_ACCESS_KEY_ID).toBeUndefined();
  });

  // info 测试用例 6: 主动设置的会话变量（如 ANTHROPIC_MODEL）仍被保留
  it('buildEnvironment 主动设置的会话变量保留（不被自身过滤误删）', () => {
    const env = buildEnvironment({
      model: 'claude-sonnet-4',
      configDir: '/user/config',
    });

    // info 这些由 buildEnvironment 步骤 1/4 主动设置，必须保留
    expect(env.ANTHROPIC_MODEL).toBe('claude-sonnet-4');
    expect(env.CLAUDE_CONFIG_DIR).toBe('/user/config');
  });

  // info 测试用例 7: 子进程凭据类从 process.env 残留也被清除
  it('process.env 中残留的凭据类（如 OPENAI_API_KEY）被清除', () => {
    // info 模拟 process.env 残留（通过 buildEnvironment 不直接读 process.env，但通过子进程清除路径）
    // info buildEnvironment 不合并 process.env，这里验证 CHILD_PROCESS_CREDENTIAL_KEYS 清除路径
    // info 通过 userEnvVars 注入并验证最终不残留
    const env = buildEnvironment({
      userEnvVars: {
        DEEPSEEK_API_KEY: 'sk-deepseek',
        PERPLEXITY_API_KEY: 'pplx-xxx',
      },
    });

    expect(env.DEEPSEEK_API_KEY).toBeUndefined();
    expect(env.PERPLEXITY_API_KEY).toBeUndefined();
  });
});

// info P1-4: needsPrivateSkillPlugin 判断是否需要注入私有 skill 插件目录
describe('P1-4 needsPrivateSkillPlugin 私有 skill 插件判断', () => {
  // info 测试用例 1: 外部 CLI 提供者需要私有 skill 插件
  it('isExternalCli=true 时返回 true', () => {
    expect(needsPrivateSkillPlugin(true, undefined)).toBe(true);
  });

  // info 测试用例 2: 内置角色 assistant 需要私有 skill 插件
  it('builtinRole 为 assistant 时返回 true', () => {
    expect(needsPrivateSkillPlugin(false, 'assistant')).toBe(true);
  });

  // info 测试用例 3: 内置角色 skill-creator 需要私有 skill 插件
  it('builtinRole 为 skill-creator 时返回 true', () => {
    expect(needsPrivateSkillPlugin(false, 'skill-creator')).toBe(true);
  });

  // info 测试用例 4: 空字符串内置角色不需要私有 skill 插件
  it('builtinRole 为空字符串时返回 false', () => {
    expect(needsPrivateSkillPlugin(false, '')).toBe(false);
  });

  // info 测试用例 5: 空白字符串内置角色不需要私有 skill 插件
  it('builtinRole 为空白字符串时返回 false', () => {
    expect(needsPrivateSkillPlugin(false, '   ')).toBe(false);
  });

  // info 测试用例 6: 无外部 CLI 且无内置角色时返回 false
  it('isExternalCli=false 且无 builtinRole 时返回 false', () => {
    expect(needsPrivateSkillPlugin(false, undefined)).toBe(false);
  });

  // info 测试用例 7: 外部 CLI 与内置角色同时存在仍返回 true
  it('isExternalCli=true 且有 builtinRole 时返回 true', () => {
    expect(needsPrivateSkillPlugin(true, 'assistant')).toBe(true);
  });
});

// info P1-4: buildPlugins 构建插件配置列表
describe('P1-4 buildPlugins 插件配置构建', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'build-plugins-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // info 辅助：在工作区创建一个有效插件目录
  const createPlugin = (dir: string, name: string): string => {
    const pluginDir = path.join(dir, '.claude', 'plugins', name);
    fs.mkdirSync(path.join(pluginDir, '.claude-plugin'), { recursive: true });
    fs.writeFileSync(
      path.join(pluginDir, '.claude-plugin', 'plugin.json'),
      JSON.stringify({ name, version: '1.0.0' }),
    );
    return pluginDir;
  };

  // info 测试用例 1: 无插件且不需要私有插件时返回 undefined
  it('无插件且不需要私有插件时返回 undefined', async () => {
    const result = await buildPlugins(tmpDir, {
      isExternalCli: false,
      builtinRole: undefined,
    });

    expect(result).toBeUndefined();
  });

  // info 测试用例 2: 有 workspace 插件但不需要私有插件时返回 workspace 插件
  it('有 workspace 插件但不需要私有插件时返回 workspace 插件', async () => {
    const pluginPath = createPlugin(tmpDir, 'ws-plugin');

    const result = await buildPlugins(tmpDir, {
      isExternalCli: false,
      builtinRole: undefined,
    });

    expect(result).toHaveLength(1);
    expect(result?.[0]).toEqual({ type: 'local', path: pluginPath });
    expect(result?.[0].skipMcpDiscovery).toBeUndefined();
  });

  // info 测试用例 3: 需要私有插件且提供目录时包含 skipMcpDiscovery 标记
  it('需要私有插件且提供目录时包含 skipMcpDiscovery=true', async () => {
    const result = await buildPlugins(tmpDir, {
      isExternalCli: true,
      builtinRole: undefined,
      skillPluginDirectory: '/path/to/private/skills',
    });

    expect(result).toHaveLength(1);
    expect(result?.[0]).toEqual({
      type: 'local',
      path: '/path/to/private/skills',
      skipMcpDiscovery: true,
    });
  });

  // info 测试用例 4: 需要私有插件但未提供目录时仅返回 workspace 插件
  it('需要私有插件但未提供目录时仅返回 workspace 插件', async () => {
    const pluginPath = createPlugin(tmpDir, 'ws-only');

    const result = await buildPlugins(tmpDir, {
      isExternalCli: true,
      builtinRole: undefined,
      // info 未提供 skillPluginDirectory
    });

    expect(result).toHaveLength(1);
    expect(result?.[0].path).toBe(pluginPath);
  });

  // info 测试用例 5: workspace 插件与私有插件合并
  it('workspace 插件与私有插件合并', async () => {
    const wsPluginPath = createPlugin(tmpDir, 'merged-ws');

    const result = await buildPlugins(tmpDir, {
      isExternalCli: false,
      builtinRole: 'assistant',
      skillPluginDirectory: '/private/skills',
    });

    expect(result).toHaveLength(2);
    // info workspace 插件无 skipMcpDiscovery
    const wsPlugin = result?.find((p) => p.path === wsPluginPath);
    expect(wsPlugin).toBeDefined();
    expect(wsPlugin?.skipMcpDiscovery).toBeUndefined();
    // info 私有插件有 skipMcpDiscovery
    const privatePlugin = result?.find((p) => p.path === '/private/skills');
    expect(privatePlugin).toBeDefined();
    expect(privatePlugin?.skipMcpDiscovery).toBe(true);
  });

  // info 测试用例 6: builtinRole 为空字符串时不注入私有插件
  it('builtinRole 为空字符串时不注入私有插件', async () => {
    const result = await buildPlugins(tmpDir, {
      isExternalCli: false,
      builtinRole: '',
      skillPluginDirectory: '/private/skills',
    });

    expect(result).toBeUndefined();
  });
});

// info P1-6: resolveRealOrNearestExistingPath 符号链接解析
describe('P1-6 resolveRealOrNearestExistingPath 符号链接解析', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'resolve-path-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  // info 测试用例 1: 存在路径返回规范化的真实路径
  it('存在路径返回规范化的真实路径', () => {
    const resolved = resolveRealOrNearestExistingPath(tmpDir);

    // info 返回值应是非空字符串且路径存在
    expect(typeof resolved).toBe('string');
    expect(resolved.length).toBeGreaterThan(0);
    expect(fs.existsSync(resolved)).toBe(true);
  });

  // info 测试用例 2: 不存在的路径返回最近已存在父路径
  it('不存在的路径返回最近已存在父路径', () => {
    const nonExistentPath = path.join(tmpDir, 'non-existent-subdir', 'deeper');

    const resolved = resolveRealOrNearestExistingPath(nonExistentPath);

    // info 返回值应非空，且其最近已存在祖先（tmpDir）应存在
    expect(typeof resolved).toBe('string');
    expect(resolved.length).toBeGreaterThan(0);
    // info 解析结果应包含 tmpDir 的真实路径作为前缀
    const tmpResolved = resolveRealOrNearestExistingPath(tmpDir);
    expect(resolved.startsWith(tmpResolved)).toBe(true);
  });

  // info 测试用例 3: 路径含 . 或 .. 时进行规范化
  it('路径含 . 或 .. 时进行规范化', () => {
    const pathWithDot = path.join(tmpDir, '.', 'subdir');

    const resolved = resolveRealOrNearestExistingPath(pathWithDot);

    // info 规范化后不应包含 . 段
    expect(resolved).not.toContain(path.sep + '.' + path.sep);
  });

  // info 测试用例 4: 空路径返回规范化形式
  it('空字符串返回规范化形式', () => {
    const resolved = resolveRealOrNearestExistingPath('');

    // info 空字符串应返回某个规范化路径（不抛错）
    expect(typeof resolved).toBe('string');
  });
});

// info P1-6: assertSystemWorkspacePath 使用 resolveRealOrNearestExistingPath 回归
describe('P1-6 assertSystemWorkspacePath 符号链接解析回归', () => {
  // info 测试用例 1: 有效路径不抛出异常（回归保护）
  it('有效路径不抛出异常', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { assertSystemWorkspacePath } = require('../settingsBuilder');
    expect(() => assertSystemWorkspacePath(process.cwd())).not.toThrow();
  });

  // info 测试用例 2: 空路径抛出异常（回归保护）
  it('空路径抛出异常', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { assertSystemWorkspacePath } = require('../settingsBuilder');
    expect(() => assertSystemWorkspacePath('')).toThrow();
    expect(() => assertSystemWorkspacePath('   ')).toThrow();
  });

  // info 测试用例 3: 不存在的路径抛出异常（回归保护）
  it('不存在的路径抛出异常', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { assertSystemWorkspacePath } = require('../settingsBuilder');
    const nonExistentPath = 'C:\\__non_existent_path_12345__';
    expect(() => assertSystemWorkspacePath(nonExistentPath)).toThrow();
  });
});

// info M4: buildDefaultAllowedToolsForMcp 内置 MCP 工具自动审批列表
describe('buildDefaultAllowedToolsForMcp 内置 MCP 工具审批列表', () => {
  // info 测试用例 1: assistantMcpEnabled=false 时不含 assistant 工具
  it('assistantMcpEnabled=false 时返回内置工具 + 记忆工具 + 自主/CLI 工具', () => {
    const result = buildDefaultAllowedToolsForMcp(false);
    expect(result).toContain('mcp__yuna-tools__*');
    expect(result).toContain('mcp__agent-memory__*');
    // info 10.1.5: 引用 AUTONOMY_TOOLS_AUTO_APPROVED / CLI_TOOLS_AUTO_APPROVED
    expect(result).toContain('mcp__autonomy-tools__cron_list');
    expect(result).toContain('mcp__autonomy-tools__notify');
    expect(result).toContain('mcp__cli-tools__cli_list');
    expect(result).toContain('mcp__cli-tools__cli_search');
    expect(result).not.toContain('mcp__assistant__*');
  });

  // info 测试用例 2: assistantMcpEnabled=true 时包含 assistant 工具
  it('assistantMcpEnabled=true 时包含 assistant 工具', () => {
    const result = buildDefaultAllowedToolsForMcp(true);
    expect(result).toContain('mcp__yuna-tools__*');
    expect(result).toContain('mcp__agent-memory__*');
    expect(result).toContain('mcp__autonomy-tools__cron_create');
    expect(result).toContain('mcp__cli-tools__cli_search');
    expect(result).toContain('mcp__assistant__*');
  });
});

// info M4b: buildClaudeCodeSessionSettings 主入口注入默认 allowedTools（10.1.4 集成验证）
describe('buildClaudeCodeSessionSettings 注入默认白名单', () => {
  // info 测试用例 1: 未显式传 allowedTools 时注入内置服务器默认白名单
  it('无显式 allowedTools 时注入默认白名单到结果', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { buildClaudeCodeSessionSettings } = require('../settingsBuilder');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const os = require('os');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('fs');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require('path');

    // info 创建临时工作目录（assertSystemWorkspacePath 要求目录存在）
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-settings-test-'));

    try {
      const result = await buildClaudeCodeSessionSettings({
        cwd,
        routeFacts: {
          routing: 'direct',
          apiKey: 'sk-test',
          baseUrl: 'https://api.anthropic.com',
          model: 'claude-sonnet-4',
        } as never,
        mcpConfigs: [],
        permissionMode: 'default',
      });

      // info 默认白名单注入到 result.allowedTools
      expect(result.allowedTools).toBeDefined();
      expect(result.allowedTools).toContain('mcp__yuna-tools__*');
      expect(result.allowedTools).toContain('mcp__autonomy-tools__cron_list');
      expect(result.allowedTools).toContain('mcp__cli-tools__cli_list');
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });

  // info 测试用例 2: 显式 allowedTools 时以显式值为准（不注入默认值）
  it('显式 allowedTools 时以显式值为准', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { buildClaudeCodeSessionSettings } = require('../settingsBuilder');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const os = require('os');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('fs');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require('path');

    // info 创建临时工作目录（assertSystemWorkspacePath 要求目录存在）
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-settings-test-'));

    try {
      const result = await buildClaudeCodeSessionSettings({
        cwd,
        routeFacts: {
          routing: 'direct',
          apiKey: 'sk-test',
          baseUrl: 'https://api.anthropic.com',
          model: 'claude-sonnet-4',
        } as never,
        mcpConfigs: [],
        permissionMode: 'default',
        allowedTools: ['Read'],
      });

      expect(result.allowedTools).toEqual(['Read']);
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });
});

// info P0: gateway 路由下 env 注入网关自生成 key（sk-yuna-*，与 auth 中间件同源，而非真实 provider key）
describe('buildClaudeCodeSessionSettings gateway 路由 env 注入', () => {
  afterEach(() => {
    delete process.env.GATEWAY_API_KEY;
  });

  // info P0 修复：网关路由统一注入 ensureGatewayApiKey 返回的 sk-yuna key
  it('gateway 路由下 ANTHROPIC_API_KEY/ANTHROPIC_AUTH_TOKEN 等于 gatewayRuntime.apiKey（而非 routeFacts.apiKey）', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { buildClaudeCodeSessionSettings } = require('../settingsBuilder');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const os = require('os');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('fs');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require('path');

    // info 模拟 env 中已存在网关 key（ensureGatewayApiKey 优先复用，不触发 store 持久化）
    process.env.GATEWAY_API_KEY = 'sk-yuna-gateway-runtime-key';

    // info 创建临时工作目录（assertSystemWorkspacePath 要求目录存在）
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-gateway-test-'));

    try {
      const result = await buildClaudeCodeSessionSettings({
        cwd,
        routeFacts: {
          routing: 'gateway',
          apiKey: 'sk-provider-real-key',
          baseUrl: 'http://preset-gateway:9999',
          model: 'claude-sonnet-4',
        } as never,
        mcpConfigs: [],
        permissionMode: 'default',
      });

      // info P0 修复：网关路由注入网关自生成 key，而不是 routeFacts 中的真实 provider key
      expect(result.env?.ANTHROPIC_API_KEY).toBe('sk-yuna-gateway-runtime-key');
      expect(result.env?.ANTHROPIC_AUTH_TOKEN).toBe(
        'sk-yuna-gateway-runtime-key',
      );
      expect(result.env?.ANTHROPIC_API_KEY).not.toBe('sk-provider-real-key');
      // info baseUrl 指向本地网关服务（mock 的 host/port）
      expect(result.env?.ANTHROPIC_BASE_URL).toBe('http://127.0.0.1:9123');
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });

  // info P0: providerKey 透传为自定义 header（x-yuna-provider-key），保证网关转发携带真实 provider 凭据
  it('gateway 路由下 providerKey 透传为自定义 header', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { buildClaudeCodeSessionSettings } = require('../settingsBuilder');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const os = require('os');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('fs');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require('path');

    process.env.GATEWAY_API_KEY = 'sk-yuna-gateway-runtime-key';

    // info 创建临时工作目录（assertSystemWorkspacePath 要求目录存在）
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-gateway-test-'));

    try {
      const result = await buildClaudeCodeSessionSettings({
        cwd,
        routeFacts: {
          routing: 'gateway',
          apiKey: 'sk-provider-real-key',
          baseUrl: 'http://preset-gateway:9999',
          model: 'claude-sonnet-4',
        } as never,
        mcpConfigs: [],
        permissionMode: 'default',
        providerKey: 'provider-abc',
      } as never);

      expect(result.env?.ANTHROPIC_CUSTOM_HEADERS).toContain(
        'x-yuna-provider-key: provider-abc',
      );
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  });
});

// info MCP 投影修复: buildMcpServers 传输类型/名称清洗/重名处理
describe('buildMcpServers MCP 服务器投影', () => {
  // info 辅助：构造 MCP 配置
  const makeConfig = (overrides: Record<string, unknown>): never =>
    ({
      id: 'test-id',
      name: 'test-server',
      transport: 'stdio',
      autoStart: false,
      autoApproveTools: [],
      disabledTools: [],
      disabledAutoApproveTools: [],
      isTrusted: true,
      sortOrder: 0,
      isActive: true,
      ...overrides,
    }) as never;

  // info 测试用例 1: stdio 传输显式声明 type: 'stdio'
  it('stdio 传输输出 type: stdio', async () => {
    const result = await buildMcpServers([
      makeConfig({ name: 'fs', transport: 'stdio', command: 'npx' }),
    ]);
    expect(result?.fs).toEqual({ type: 'stdio', command: 'npx' });
  });

  // info 测试用例 2: streamableHttp 传输映射为 type: 'http'（不再误用 sse）
  it('streamableHttp 传输输出 type: http', async () => {
    const result = await buildMcpServers([
      makeConfig({
        name: 'remote',
        transport: 'streamableHttp',
        baseUrl: 'https://example.com/mcp',
      }),
    ]);
    expect(result?.remote).toEqual({
      type: 'http',
      url: 'https://example.com/mcp',
    });
  });

  // info 测试用例 3: sse 传输保持 type: 'sse'
  it('sse 传输输出 type: sse', async () => {
    const result = await buildMcpServers([
      makeConfig({
        name: 'legacy',
        transport: 'sse',
        baseUrl: 'https://example.com/sse',
      }),
    ]);
    expect(result?.legacy).toEqual({ type: 'sse', url: 'https://example.com/sse' });
  });

  // info 测试用例 4: 含特殊字符的名称被清洗为合法键
  it('特殊字符名称被清洗', async () => {
    const result = await buildMcpServers([
      makeConfig({ name: 'my server (1)!', transport: 'stdio', command: 'npx' }),
    ]);
    expect(Object.keys(result ?? {})).toEqual(['my-server-1']);
  });

  // info 测试用例 5: 清洗后重名追加序号后缀，不静默覆盖
  it('重名服务器追加序号后缀', async () => {
    const result = await buildMcpServers([
      makeConfig({ name: 'a b', transport: 'stdio', command: 'cmd1' }),
      makeConfig({ name: 'a/b', transport: 'stdio', command: 'cmd2' }),
    ]);
    expect(Object.keys(result ?? {}).sort()).toEqual(['a-b', 'a-b-2']);
    expect(result?.['a-b']).toMatchObject({ command: 'cmd1' });
    expect(result?.['a-b-2']).toMatchObject({ command: 'cmd2' });
  });

  // info 测试用例 6: 无任何可用传输信息时跳过该 server（不再静默产出空配置）
  it('缺传输配置的 server 被跳过', async () => {
    const result = await buildMcpServers([
      makeConfig({ name: 'broken', transport: 'stdio', command: undefined }),
    ]);
    expect(result).toBeUndefined();
  });
});
