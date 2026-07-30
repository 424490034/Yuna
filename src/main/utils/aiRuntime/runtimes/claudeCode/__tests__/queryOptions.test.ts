/**
 * @jest-environment node
 */
// info queryOptions 查询选项构建器单元测试
// info 测试 createClaudeCodeQueryOptions 参数构建、内部字段剥离、cleanupSession

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('../ToolApprovalRegistry', () => ({
  toolApprovalRegistry: {
    abort: jest.fn(),
  },
}));

// info Mock settingsBuilder（避免深层依赖链中 openclaw/utils/paths 使用 import.meta 导致 ESM 解析错误）
jest.mock('../settingsBuilder', () => ({
  resolveClaudeExecutablePath: jest
    .fn()
    .mockReturnValue('/mock/path/to/claude'),
}));

import { createClaudeCodeQueryOptions, cleanupSession } from '../queryOptions';

// info AC-01: 基本选项构建
describe('createClaudeCodeQueryOptions 基本选项构建', () => {
  // info 测试用例 1: 最小参数构建
  it('最小参数构建 SDK Options', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '测试提示词',
      sessionSettings: {
        cwd: '/project',
        env: { ANTHROPIC_API_KEY: 'sk-ant-test' },
        model: 'claude-sonnet-4-20250514',
        permissionMode: 'plan',
      },
    });

    expect(options.cwd).toBe('/project');
    expect(options.model).toBe('claude-sonnet-4-20250514');
    expect(options.permissionMode).toBe('plan');
    expect(options.env).toEqual({ ANTHROPIC_API_KEY: 'sk-ant-test' });
    // info 默认 maxTurns 应为 50
    expect(options.maxTurns).toBe(50);
  });

  // info 测试用例 2: 完整参数构建
  it('完整参数构建 SDK Options', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: { ANTHROPIC_API_KEY: 'sk-ant-test' },
        model: 'claude-sonnet-4-20250514',
        permissionMode: 'plan',
        canUseTool: jest.fn(),
        mcpServers: { fs: { command: 'npx' } },
        allowedTools: ['Read', 'Edit'],
        disallowedTools: ['Bash'],
      },
      maxTurns: 100,
      maxBudgetUsd: 0.5,
    });

    expect(options.maxTurns).toBe(100);
    expect(options.maxBudgetUsd).toBe(0.5);
    // info 验证 MCP 服务器配置
    expect(options.mcpServers).toBeDefined();
    // info 验证工具权限
    expect(options.canUseTool).toBeDefined();
    // info 验证 allowedTools/disallowedTools
    expect(options.allowedTools).toEqual(['Read', 'Edit']);
    expect(options.disallowedTools).toEqual(['Bash']);
  });

  // info 测试用例 3: 默认 maxTurns 为 50
  it('未指定 maxTurns 时默认 50', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
    });

    expect(options.maxTurns).toBe(50);
  });
});

// info AC-02: 内部字段剥离
describe('createClaudeCodeQueryOptions 内部字段剥离', () => {
  // info 测试用例 1: prompt 不传递到 SDK Options
  it('prompt 不传递到 SDK Options', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '不应出现在 options 中的提示词',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
    });

    // info prompt 是 SDK query() 的参数，不是 Options 的字段
    expect((options as unknown as Record<string, unknown>).prompt).toBeUndefined();
  });

  // info 测试用例 2: callbacks 不传递到 SDK Options
  it('callbacks 不传递到 SDK Options', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
      callbacks: {
        onChunk: jest.fn(),
        onDone: jest.fn(),
        onError: jest.fn(),
      },
    });

    // info callbacks 是内部字段，不应出现在 SDK Options 中
    expect((options as unknown as Record<string, unknown>).callbacks).toBeUndefined();
  });

  // info 测试用例 3: sessionSettings 不传递到 SDK Options
  it('sessionSettings 不传递到 SDK Options', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
    });

    // info sessionSettings 是内部字段
    expect((options as unknown as Record<string, unknown>).sessionSettings).toBeUndefined();
  });
});

// info AC-03: resume 会话恢复
describe('createClaudeCodeQueryOptions resume 会话恢复', () => {
  // info 测试用例 1: 设置 resume 选项
  it('传入 resume 时设置 resume 字段', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
      resume: 'session_abc123',
    });

    expect((options as unknown as Record<string, unknown>).resume).toBe('session_abc123');
  });

  // info 测试用例 2: 不传 resume 时不设置
  it('不传 resume 时不设置 resume 字段', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
    });

    expect((options as unknown as Record<string, unknown>).resume).toBeUndefined();
  });
});

// info AC-04: abortSignal 集成
describe('createClaudeCodeQueryOptions abortSignal 集成', () => {
  // info 测试用例 1: 传入 abortSignal 时创建 abortController
  it('传入 abortSignal 时创建 abortController', () => {
    const ac = new AbortController();
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
      abortSignal: ac.signal,
    });

    // info abortController 应被创建
    expect(options.abortController).toBeDefined();
    expect(options.abortController).toBeInstanceOf(AbortController);
  });

  // info 测试用例 2: 不传 abortSignal 时不创建
  it('不传 abortSignal 时不创建 abortController', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
    });

    expect(options.abortController).toBeUndefined();
  });

  // info 测试用例 3: 已中止的 signal 立即中止 controller
  it('已中止的 signal 立即中止 controller', () => {
    const ac = new AbortController();
    ac.abort();

    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
      abortSignal: ac.signal,
    });

    expect(options.abortController?.signal.aborted).toBe(true);
  });
});

// info AC-05: 结构化输出格式
describe('createClaudeCodeQueryOptions 结构化输出格式', () => {
  // info 测试用例 1: 设置 outputFormat
  it('传入 outputFormat 时设置 outputFormat 字段', () => {
    const schema = {
      type: 'json_schema' as const,
      json_schema: {
        name: 'test_schema',
        schema: { type: 'object', properties: { result: { type: 'string' } } },
      },
    };

    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
      outputFormat: schema,
    });

    expect((options as unknown as Record<string, unknown>).outputFormat).toBeDefined();
  });

  // info 测试用例 2: 不传 outputFormat 时不设置
  it('不传 outputFormat 时不设置 outputFormat 字段', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
    });

    expect((options as unknown as Record<string, unknown>).outputFormat).toBeUndefined();
  });
});

// info AC-06: stderr 回调
describe('createClaudeCodeQueryOptions stderr 回调', () => {
  // info 测试用例 1: 传入 stderr 时设置 stderr 字段
  it('传入 stderr 时设置 stderr 字段', () => {
    const stderrFn = jest.fn();
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
      stderr: stderrFn,
    });

    expect((options as unknown as Record<string, unknown>).stderr).toBe(stderrFn);
  });

  // info 测试用例 2: 不传 stderr 时不设置
  it('不传 stderr 时不设置 stderr 字段', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
    });

    expect((options as unknown as Record<string, unknown>).stderr).toBeUndefined();
  });
});

// info AC-07: extraOptions 合并
describe('createClaudeCodeQueryOptions extraOptions 合并', () => {
  // info 测试用例 1: extraOptions 合并到 options
  it('extraOptions 合并到 options', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
      extraOptions: {
        maxTokens: 4096,
        temperature: 0.7,
      } as never,
    });

    expect((options as unknown as Record<string, unknown>).maxTokens).toBe(4096);
    // info extraOptions 本身不应出现在 options 中
    expect((options as unknown as Record<string, unknown>).extraOptions).toBeUndefined();
  });
});

// info AC-08: includePartialMessages 默认开启
describe('createClaudeCodeQueryOptions includePartialMessages 默认开启', () => {
  // info 测试用例 1: 未显式指定时默认为 true
  it('未显式指定时 includePartialMessages 默认为 true', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
    });

    // info 默认开启以确保流式块完整
    expect(options.includePartialMessages).toBe(true);
  });

  // info 测试用例 2: 通过 extraOptions 显式传入 true 时仍为 true
  it('通过 extraOptions 显式传入 true 时保持 true', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
      extraOptions: { includePartialMessages: true } as never,
    });

    expect(options.includePartialMessages).toBe(true);
  });

  // info 测试用例 3: 通过 extraOptions 显式传入 false 时使用 false
  it('通过 extraOptions 显式传入 false 时覆盖为 false', () => {
    const options = createClaudeCodeQueryOptions({
      prompt: '测试',
      sessionSettings: {
        cwd: '/project',
        env: {},
        permissionMode: 'plan',
      },
      extraOptions: { includePartialMessages: false } as never,
    });

    // info 调用方显式关闭时尊重其选择
    expect(options.includePartialMessages).toBe(false);
  });
});

// info AC-09: cleanupSession 清理
describe('cleanupSession 清理', () => {
  // info 测试用例 1: cleanupSession 调用 toolApprovalRegistry.abort
  it('cleanupSession 调用 toolApprovalRegistry.abort', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { toolApprovalRegistry } = require('../ToolApprovalRegistry');

    cleanupSession('test-session');

    expect(toolApprovalRegistry.abort).toHaveBeenCalledWith('test-session', 'session-cleaned-up');
  });
});