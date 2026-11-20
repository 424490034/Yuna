/**
 * @jest-environment node
 */
// info MCP Transport 模块单元测试
// info 覆盖:脱敏、传输降级、Shell 环境、命令查找、二进制回退、stdio 构建、OAuth 辅助

// info mock logger 避免 electron-log 加载链
jest.mock('../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info mock BuiltinMcpRegistry 避免内置 server 加载链
jest.mock('../builtins/registry', () => ({
  BuiltinMcpRegistry: {
    getClientTransport: jest.fn().mockReturnValue({ __inMemory: true }),
  },
}));

// info mock StdioClientTransport 以捕获构造参数
jest.mock('@modelcontextprotocol/sdk/client/stdio.js', () => ({
  StdioClientTransport: jest.fn().mockImplementation((opts: unknown) => ({
    __transportOpts: opts,
  })),
}));

// info mock child_process 控制命令查找行为
jest.mock('node:child_process', () => ({
  spawn: jest.fn(),
}));

// info mock 远程 transport 以便断言其收到的 fetch 配置
jest.mock('@modelcontextprotocol/sdk/client/sse.js', () => {
  const actual = jest.requireActual('@modelcontextprotocol/sdk/client/sse.js');
  return {
    ...actual,
    SSEClientTransport: jest
      .fn()
      .mockImplementation((url: unknown, opts: unknown) => ({ __url: url, __opts: opts })),
  };
});

// info mock Streamable HTTP transport 以便断言其收到的 fetch 配置
jest.mock('@modelcontextprotocol/sdk/client/streamableHttp.js', () => {
  const actual = jest.requireActual('@modelcontextprotocol/sdk/client/streamableHttp.js');
  return {
    ...actual,
    StreamableHTTPClientTransport: jest
      .fn()
      .mockImplementation((url: unknown, opts: unknown) => ({ __url: url, __opts: opts })),
  };
});

import { spawn } from 'node:child_process';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';

import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { SSEClientTransport, SseError } from '@modelcontextprotocol/sdk/client/sse.js';
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError,
} from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import {
  redactSensitive,
  getTransportCandidates,
  isTransportFallbackError,
  getShellEnv,
  refreshShellEnv,
  clearShellEnvCache,
  findCommandInShellEnv,
  getBinaryName,
  getBinaryPath,
  isBinaryExists,
  setBinarySearchDirsProvider,
  buildStdioTransport,
  buildSseTransport,
  buildStreamableHttpTransport,
  createTransport,
  runTransportFallback,
  finishAuth,
  OAUTH_CALLBACK_TIMEOUT_MS,
} from '../transport/index';
import { __resetMcpExtraCaCache } from '../mcpExtraCaCore';
import { __resetMcpCaDispatcherCache } from '../mcpHttpFetchCore';
import type { McpServerConfig } from '../types';

// info 构造 SseError 辅助(event 参数不参与降级判断，用 undefined 占位)
function makeSseError(code: number): SseError {
  return new SseError(code, 'test', undefined as never);
}

// info 构造 mock 子进程
interface MockChild {
  stdout: { on: jest.Mock };
  stderr: { on: jest.Mock };
  on: jest.Mock;
  kill: jest.Mock;
}

// info 配置 spawn 返回的子进程行为
function mockSpawnChild(opts: {
  stdout?: string;
  stderr?: string;
  code?: number;
  error?: Error;
  delay?: number;
}): MockChild {
  const delay = opts.delay ?? 0;
  const child: MockChild = {
    stdout: {
      on: jest.fn((event: string, cb: (d: Buffer) => void) => {
        if (event === 'data' && opts.stdout !== undefined) {
          const out = opts.stdout;
          setTimeout(() => cb(Buffer.from(out)), delay);
        }
      }),
    },
    stderr: {
      on: jest.fn((event: string, cb: (d: Buffer) => void) => {
        if (event === 'data' && opts.stderr !== undefined) {
          const err = opts.stderr;
          setTimeout(() => cb(Buffer.from(err)), delay);
        }
      }),
    },
    on: jest.fn((event: string, cb: (...args: unknown[]) => void) => {
      if (event === 'close' && opts.code !== undefined) {
        setTimeout(() => cb(opts.code), delay + 10);
      }
      if (event === 'error' && opts.error) {
        setTimeout(() => cb(opts.error), delay);
      }
    }),
    kill: jest.fn(),
  };
  (spawn as jest.Mock).mockImplementation(() => child);
  return child;
}

// info 基础 server 配置工厂
function makeConfig(over: Partial<McpServerConfig> = {}): McpServerConfig {
  return {
    id: 'srv-1',
    name: 'test',
    transport: 'stdio',
    command: 'npx',
    args: ['@some/pkg'],
    autoStart: true,
    autoApproveTools: [],
    disabledTools: [],
    disabledAutoApproveTools: [],
    isTrusted: true,
    sortOrder: 0,
    isActive: true,
    shareWithOpenclaw: false,
    createdAt: 0,
    updatedAt: 0,
    ...over,
  };
}

// info 获取 stdio 构造时传入的参数
function getLastStdioOpts(): {
  command: string;
  args: string[];
  env: Record<string, string>;
  stderr: string;
} {
  const calls = (StdioClientTransport as unknown as jest.Mock).mock.calls;
  return calls[calls.length - 1][0] as {
    command: string;
    args: string[];
    env: Record<string, string>;
    stderr: string;
  };
}

describe('redactSensitive 脱敏函数', () => {
  it('遮蔽 authorization/apiKey/token 字段', () => {
    const input = {
      authorization: 'Bearer secret',
      apiKey: 'key-123',
      token: 'tok-abc',
      normal: 'keep',
    };
    const result = redactSensitive(input);
    expect(result.authorization).toBe('<redacted>');
    expect(result.apiKey).toBe('<redacted>');
    expect(result.token).toBe('<redacted>');
    expect(result.normal).toBe('keep');
  });

  it('截断超长字符串', () => {
    const long = 'x'.repeat(400);
    const result = redactSensitive({ data: long });
    expect(result.data).toContain('…<100 more>');
    expect(result.data.length).toBeLessThan(long.length);
  });

  it('检测循环引用并标记 [Circular]', () => {
    const obj: { a: number; self?: unknown } = { a: 1 };
    obj.self = obj;
    const result = redactSensitive(obj);
    expect(result.self).toBe('[Circular]');
  });

  it('递归处理嵌套对象与数组', () => {
    const input = {
      list: [{ apiKey: 'k' }, { normal: 'n' }],
      nested: { token: 't' },
    };
    const result = redactSensitive(input);
    expect(result.list[0].apiKey).toBe('<redacted>');
    expect(result.list[1].normal).toBe('n');
    expect(result.nested.token).toBe('<redacted>');
  });

  it('原值不被修改且 null/undefined 透传', () => {
    const input = { a: null, b: undefined, c: 'str' };
    const result = redactSensitive(input);
    expect(result.a).toBeNull();
    expect(result.b).toBeUndefined();
    expect(result.c).toBe('str');
  });
});

describe('getTransportCandidates 传输候选', () => {
  it('sse + baseUrl 返回 [sse, streamableHttp]', () => {
    const cfg = makeConfig({ transport: 'sse', baseUrl: 'http://x' });
    expect(getTransportCandidates(cfg)).toEqual(['sse', 'streamableHttp']);
  });

  it('streamableHttp + baseUrl 返回 [streamableHttp, sse]', () => {
    const cfg = makeConfig({ transport: 'streamableHttp', baseUrl: 'http://x' });
    expect(getTransportCandidates(cfg)).toEqual(['streamableHttp', 'sse']);
  });

  it('stdio 返回 null', () => {
    expect(getTransportCandidates(makeConfig({ transport: 'stdio' }))).toBeNull();
  });

  it('inMemory 返回 null', () => {
    expect(getTransportCandidates(makeConfig({ transport: 'inMemory' }))).toBeNull();
  });

  it('无 baseUrl 返回 null', () => {
    const cfg = makeConfig({ transport: 'sse' });
    cfg.baseUrl = undefined;
    expect(getTransportCandidates(cfg)).toBeNull();
  });
});

describe('isTransportFallbackError 降级判定', () => {
  it('SseError 405 可降级', () => {
    expect(isTransportFallbackError(makeSseError(405))).toBe(true);
  });

  it('SseError 401 不可降级', () => {
    expect(isTransportFallbackError(makeSseError(401))).toBe(false);
  });

  it('文案含 HTTP 404/405 时可降级（无 SseError 类型）', () => {
    expect(isTransportFallbackError(new Error('Error POSTing to endpoint (HTTP 404)'))).toBe(true);
    expect(isTransportFallbackError(new Error('Error POSTing to endpoint (HTTP 405)'))).toBe(true);
  });

  it('文案含 HTTP 401/403/500 时不可降级', () => {
    expect(isTransportFallbackError(new Error('Error POSTing to endpoint (HTTP 401)'))).toBe(false);
    expect(isTransportFallbackError(new Error('Error POSTing to endpoint (HTTP 403)'))).toBe(false);
    expect(isTransportFallbackError(new Error('Error POSTing to endpoint (HTTP 500)'))).toBe(false);
  });

  it('文案中的非 3 位数字不识别为状态码', () => {
    expect(isTransportFallbackError(new Error('Error POSTing to endpoint (HTTP 4040)'))).toBe(false);
    expect(isTransportFallbackError(new Error('retry after 4050ms'))).toBe(false);
  });

  it('StreamableHTTPError 405 可降级', () => {
    expect(isTransportFallbackError(new StreamableHTTPError(405, 'm'))).toBe(true);
  });

  it('StreamableHTTPError 404 可降级', () => {
    expect(isTransportFallbackError(new StreamableHTTPError(404, 'm'))).toBe(true);
  });

  it('StreamableHTTPError 500 不可降级', () => {
    expect(isTransportFallbackError(new StreamableHTTPError(500, 'm'))).toBe(false);
  });

  it('普通 Error 不可降级', () => {
    expect(isTransportFallbackError(new Error('boom'))).toBe(false);
  });

  it('undefined 不可降级', () => {
    expect(isTransportFallbackError(undefined)).toBe(false);
  });
});

describe('getShellEnv Shell 环境获取', () => {
  beforeEach(() => {
    clearShellEnvCache();
    (spawn as jest.Mock).mockClear();
  });

  it('返回 process.env 的副本', async () => {
    process.env.__TEST_SHELL_KEY = 'value-1';
    const env = await getShellEnv();
    expect(env.__TEST_SHELL_KEY).toBe('value-1');
    delete process.env.__TEST_SHELL_KEY;
  });

  it('缓存:第二次调用不重复获取', async () => {
    const first = await getShellEnv();
    const second = await getShellEnv();
    expect(second).toEqual(first);
  });

  it('返回浅拷贝:修改不影响缓存', async () => {
    const first = await getShellEnv();
    first.__MUTATED = 'yes';
    const second = await getShellEnv();
    expect(second.__MUTATED).toBeUndefined();
  });

  it('refreshShellEnv 清空缓存后重新获取', async () => {
    const before = await getShellEnv();
    process.env.__TEST_REFRESH = 'new';
    const after = await refreshShellEnv();
    expect(after.__TEST_REFRESH).toBe('new');
    expect(before).not.toBe(after);
    delete process.env.__TEST_REFRESH;
  });
});

describe('findCommandInShellEnv 命令查找', () => {
  beforeEach(() => {
    (spawn as jest.Mock).mockClear();
  });

  it('非法命令名返回 null', async () => {
    const result = await findCommandInShellEnv('bad;rm', { PATH: '/usr/bin' });
    expect(result).toBeNull();
    expect((spawn as jest.Mock)).not.toHaveBeenCalled();
  });

  it('Windows where 找到 .exe 返回路径', async () => {
    if (process.platform !== 'win32') return;
    mockSpawnChild({ stdout: 'C:\\nodejs\\npx.exe\r\n', code: 0 });
    const result = await findCommandInShellEnv('npx', { Path: 'C:\\nodejs' });
    expect(result).toBe('C:\\nodejs\\npx.exe');
  });

  it('Windows where 仅返回 .cmd 时返回 .cmd 路径(cross-spawn 可执行)', async () => {
    if (process.platform !== 'win32') return;
    mockSpawnChild({ stdout: 'C:\\nodejs\\npx.cmd\r\n', code: 0 });
    const result = await findCommandInShellEnv('npx', { Path: 'C:\\nodejs' });
    expect(result).toBe('C:\\nodejs\\npx.cmd');
  });

  it('Windows where 返回 .exe 与 .cmd 时优先 .exe', async () => {
    if (process.platform !== 'win32') return;
    mockSpawnChild({ stdout: 'C:\\nodejs\\npx.cmd\r\nC:\\nodejs\\npx.exe\r\n', code: 0 });
    const result = await findCommandInShellEnv('npx', { Path: 'C:\\nodejs' });
    expect(result).toBe('C:\\nodejs\\npx.exe');
  });

  it('Windows where 仅返回 .ps1 时视为未找到(无法直接 spawn)', async () => {
    if (process.platform !== 'win32') return;
    mockSpawnChild({ stdout: 'C:\\nodejs\\npx.ps1\r\n', code: 0 });
    const result = await findCommandInShellEnv('npx', { Path: 'C:\\nodejs' });
    expect(result).toBeNull();
  });

  it('where 退出码非 0 返回 null', async () => {
    if (process.platform !== 'win32') return;
    mockSpawnChild({ stdout: '', code: 1 });
    const result = await findCommandInShellEnv('npx', { Path: '' });
    expect(result).toBeNull();
  });

  it('spawn error 返回 null', async () => {
    mockSpawnChild({ error: new Error('spawn failed') });
    const result = await findCommandInShellEnv('npx', { Path: '' });
    expect(result).toBeNull();
  });

  it('取消信号中止命令查找并 kill 子进程', async () => {
    const silentChild: MockChild = {
      stdout: { on: jest.fn() },
      stderr: { on: jest.fn() },
      on: jest.fn(),
      kill: jest.fn(),
    };
    (spawn as jest.Mock).mockImplementation(() => silentChild);
    const controller = new AbortController();
    const reason = new Error('建连已取消');
    const promise = findCommandInShellEnv(
      'npx',
      { Path: '' },
      controller.signal,
    );
    controller.abort(reason);
    await expect(promise).rejects.toBe(reason);
    expect(silentChild.kill).toHaveBeenCalled();
  });

  it('预取消信号不启动命令查找进程', async () => {
    const controller = new AbortController();
    const reason = new Error('已取消');
    controller.abort(reason);
    await expect(
      findCommandInShellEnv('npx', { Path: '' }, controller.signal),
    ).rejects.toBe(reason);
    expect(spawn).not.toHaveBeenCalled();
  });

  it('命令查找超时返回 null 并 kill 子进程', async () => {
    jest.useFakeTimers();
    const silentChild: MockChild = {
      stdout: { on: jest.fn() },
      stderr: { on: jest.fn() },
      on: jest.fn(),
      kill: jest.fn(),
    };
    (spawn as jest.Mock).mockImplementation(() => silentChild);
    const promise = findCommandInShellEnv('npx', { Path: '' });
    jest.advanceTimersByTime(6000);
    const result = await promise;
    expect(result).toBeNull();
    expect(silentChild.kill).toHaveBeenCalled();
    jest.useRealTimers();
  });
});

describe('getBinaryName / getBinaryPath / isBinaryExists 二进制回退', () => {
  const tmpDirs: string[] = [];

  // info 创建临时二进制目录
  function makeTmpBinDir(files: string[]): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-bin-'));
    tmpDirs.push(dir);
    for (const f of files) {
      fs.writeFileSync(path.join(dir, f), '');
    }
    return dir;
  }

  afterEach(() => {
    setBinarySearchDirsProvider(null);
    for (const d of tmpDirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
    tmpDirs.length = 0;
  });

  it('getBinaryName 在 Windows 追加 .exe', () => {
    if (process.platform === 'win32') {
      expect(getBinaryName('bun')).toBe('bun.exe');
    } else {
      expect(getBinaryName('bun')).toBe('bun');
    }
  });

  it('getBinaryPath 在搜索目录中找到二进制', async () => {
    const binName = process.platform === 'win32' ? 'bun.exe' : 'bun';
    const dir = makeTmpBinDir([binName]);
    setBinarySearchDirsProvider(() => [dir]);
    const result = await getBinaryPath('bun');
    expect(result).toBe(path.join(dir, binName));
    expect(await isBinaryExists('bun')).toBe(true);
  });

  it('getBinaryPath 找不到时返回原名', async () => {
    const dir = makeTmpBinDir([]);
    setBinarySearchDirsProvider(() => [dir]);
    const result = await getBinaryPath('npx');
    const expected = process.platform === 'win32' ? 'npx.exe' : 'npx';
    expect(result).toBe(expected);
    expect(await isBinaryExists('npx')).toBe(false);
  });

  it('getBinaryPath 无参返回首个搜索目录', async () => {
    const dir = makeTmpBinDir([]);
    setBinarySearchDirsProvider(() => [dir]);
    const result = await getBinaryPath();
    expect(result).toBe(dir);
  });

  it('getBinaryPath 无参且无搜索目录返回空串', async () => {
    setBinarySearchDirsProvider(() => []);
    const result = await getBinaryPath();
    expect(result).toBe('');
  });

  it('isBinaryExists 在多个搜索目录中查找', async () => {
    const emptyDir = makeTmpBinDir([]);
    const binName = process.platform === 'win32' ? 'uvx.exe' : 'uvx';
    const binDir = makeTmpBinDir([binName]);
    setBinarySearchDirsProvider(() => [emptyDir, binDir]);
    expect(await isBinaryExists('uvx')).toBe(true);
  });
});

describe('buildStdioTransport stdio 构建器', () => {
  beforeEach(() => {
    (StdioClientTransport as unknown as jest.Mock).mockClear();
  });

  it('command=npx 且系统有 npx 时使用系统 npx 路径', async () => {
    const cfg = makeConfig({ command: 'npx', args: ['@some/pkg'] });
    const transport = await buildStdioTransport(cfg, {
      shellEnv: { PATH: '/usr/bin' },
      findCommand: async (cmd) => (cmd === 'npx' ? '/usr/bin/npx' : null),
      binaryExists: async () => false,
      binaryPath: async () => '',
    });
    const opts = getLastStdioOpts();
    expect(opts.command).toBe('/usr/bin/npx');
    expect(opts.args).toEqual(['@some/pkg']);
    expect(opts.stderr).toBe('pipe');
    expect(transport).toBeDefined();
  });

  it('command=npx 系统无 npx 但有捆绑 bun 时回退并转换 args', async () => {
    const cfg = makeConfig({ command: 'npx', args: ['@some/pkg'] });
    await buildStdioTransport(cfg, {
      shellEnv: { PATH: '/usr/bin' },
      findCommand: async () => null,
      binaryExists: async (n) => n === 'bun',
      binaryPath: async (n) => `/opt/bin/${n}`,
    });
    const opts = getLastStdioOpts();
    expect(opts.command).toBe('/opt/bin/bun');
    // info args 应被转换为 [x, -y, @some/pkg]
    expect(opts.args).toEqual(['x', '-y', '@some/pkg']);
  });

  it('command=npx 已含 -y 和 x 时不重复添加', async () => {
    const cfg = makeConfig({ command: 'npx', args: ['x', '-y', '@some/pkg'] });
    await buildStdioTransport(cfg, {
      shellEnv: {},
      findCommand: async () => null,
      binaryExists: async () => true,
      binaryPath: async () => '/opt/bin/bun',
    });
    const opts = getLastStdioOpts();
    expect(opts.args).toEqual(['x', '-y', '@some/pkg']);
  });

  it('command=npx 系统无 npx 且无捆绑 bun 时抛错', async () => {
    const cfg = makeConfig({ command: 'npx' });
    await expect(
      buildStdioTransport(cfg, {
        shellEnv: {},
        findCommand: async () => null,
        binaryExists: async () => false,
        binaryPath: async () => '',
      }),
    ).rejects.toThrow(/npx/);
  });

  it('signal 已中止时在构建前抛 AbortError', async () => {
    const cfg = makeConfig({ command: 'npx' });
    const controller = new AbortController();
    controller.abort();
    await expect(
      buildStdioTransport(cfg, {
        shellEnv: {},
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(StdioClientTransport).not.toHaveBeenCalled();
  });

  it('命令解析期间中止时不再构造 transport', async () => {
    const cfg = makeConfig({ command: 'npx' });
    const controller = new AbortController();
    await expect(
      buildStdioTransport(cfg, {
        shellEnv: {},
        findCommand: async () => {
          controller.abort();
          return '/usr/bin/npx';
        },
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(StdioClientTransport).not.toHaveBeenCalled();
  });

  it('command=uvx 系统有 uvx 时使用系统路径', async () => {
    const cfg = makeConfig({ command: 'uvx', args: ['tool'] });
    await buildStdioTransport(cfg, {
      shellEnv: {},
      findCommand: async (cmd) => (cmd === 'uvx' ? '/usr/bin/uvx' : null),
      binaryExists: async () => false,
      binaryPath: async () => '',
    });
    const opts = getLastStdioOpts();
    expect(opts.command).toBe('/usr/bin/uvx');
    expect(opts.args).toEqual(['tool']);
  });

  it('command=uvx 系统无 uvx 但有捆绑版本时回退', async () => {
    const cfg = makeConfig({ command: 'uvx', args: ['tool'] });
    await buildStdioTransport(cfg, {
      shellEnv: {},
      findCommand: async () => null,
      binaryExists: async (n) => n === 'uvx',
      binaryPath: async (n) => `/opt/bin/${n}`,
    });
    const opts = getLastStdioOpts();
    expect(opts.command).toBe('/opt/bin/uvx');
  });

  it('command=uvx 系统无 uvx 且无捆绑版本时抛错', async () => {
    const cfg = makeConfig({ command: 'uvx' });
    await expect(
      buildStdioTransport(cfg, {
        shellEnv: {},
        findCommand: async () => null,
        binaryExists: async () => false,
        binaryPath: async () => '',
      }),
    ).rejects.toThrow(/uvx/);
  });

  it('command=其他命令时直接使用', async () => {
    const cfg = makeConfig({ command: 'python', args: ['server.py'] });
    await buildStdioTransport(cfg, {
      shellEnv: {},
      findCommand: async () => null,
      binaryExists: async () => false,
      binaryPath: async () => '',
    });
    const opts = getLastStdioOpts();
    expect(opts.command).toBe('python');
    expect(opts.args).toEqual(['server.py']);
  });

  it('env 合并 shellEnv 与 config.env', async () => {
    const cfg = makeConfig({
      command: 'python',
      env: { CUSTOM_VAR: 'custom', PATH: '/overridden' },
    });
    await buildStdioTransport(cfg, {
      shellEnv: { PATH: '/usr/bin', HOME: '/home' },
      findCommand: async () => null,
      binaryExists: async () => false,
      binaryPath: async () => '',
    });
    const opts = getLastStdioOpts();
    expect(opts.env.HOME).toBe('/home');
    expect(opts.env.CUSTOM_VAR).toBe('custom');
    // info config.env 覆盖 shellEnv
    expect(opts.env.PATH).toBe('/overridden');
  });

  it('不修改 config.args 与 config.env', async () => {
    const cfg = makeConfig({ command: 'npx', args: ['@pkg'], env: { A: '1' } });
    const originalArgs = [...(cfg.args as string[])];
    const originalEnv = { ...cfg.env };
    await buildStdioTransport(cfg, {
      shellEnv: {},
      findCommand: async () => null,
      binaryExists: async () => true,
      binaryPath: async () => '/bun',
    });
    expect(cfg.args).toEqual(originalArgs);
    expect(cfg.env).toEqual(originalEnv);
  });

  it('command 省略时默认为 npx', async () => {
    const cfg = makeConfig();
    cfg.command = undefined;
    await buildStdioTransport(cfg, {
      shellEnv: {},
      findCommand: async () => '/usr/bin/npx',
      binaryExists: async () => false,
      binaryPath: async () => '',
    });
    const opts = getLastStdioOpts();
    expect(opts.command).toBe('/usr/bin/npx');
  });
});

// info 读取远程 transport mock 最近一次构造选项
function getLastTransportFetch(mock: jest.Mock): (url: string, init?: RequestInit) => Promise<Response> {
  const calls = mock.mock.calls;
  const opts = calls[calls.length - 1][1] as { fetch: (url: string, init?: RequestInit) => Promise<Response> };
  return opts.fetch;
}

describe('buildSseTransport / buildStreamableHttpTransport', () => {
  let originalEnv: string | undefined;

  beforeEach(() => {
    originalEnv = process.env.NODE_EXTRA_CA_CERTS;
    delete process.env.NODE_EXTRA_CA_CERTS;
    __resetMcpExtraCaCache();
    __resetMcpCaDispatcherCache();
    (SSEClientTransport as unknown as jest.Mock).mockClear();
    (StreamableHTTPClientTransport as unknown as jest.Mock).mockClear();
  });

  afterEach(() => {
    if (originalEnv === undefined) delete process.env.NODE_EXTRA_CA_CERTS;
    else process.env.NODE_EXTRA_CA_CERTS = originalEnv;
    __resetMcpExtraCaCache();
    __resetMcpCaDispatcherCache();
    jest.restoreAllMocks();
  });

  it('buildSseTransport 创建 SSEClientTransport', async () => {
    const cfg = makeConfig({ transport: 'sse', baseUrl: 'http://localhost:1234/sse' });
    const t = await buildSseTransport(cfg);
    expect(t).toBeDefined();
    expect(SSEClientTransport).toHaveBeenCalledTimes(1);
  });

  it('SSE transport 收到的 fetch 合并配置头后真正发送', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok'));
    const cfg = makeConfig({
      transport: 'sse',
      baseUrl: 'http://localhost:1234/sse',
      headers: { Authorization: 'Bearer cfg', 'X-Tenant': 'tenant-1' },
    });
    await buildSseTransport(cfg);
    const configuredFetch = getLastTransportFetch(SSEClientTransport as unknown as jest.Mock);
    expect(typeof configuredFetch).toBe('function');

    await configuredFetch('http://localhost:1234/sse', {
      method: 'POST',
      headers: { 'Mcp-Session-Id': 's-1' },
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer cfg');
    expect(headers['X-Tenant']).toBe('tenant-1');
    expect(headers['Mcp-Session-Id']).toBe('s-1');
  });

  it('Streamable HTTP transport 收到的 fetch 合并配置头后真正发送', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok'));
    const cfg = makeConfig({
      transport: 'streamableHttp',
      baseUrl: 'http://localhost:1234/mcp',
      headers: { 'X-API-Key': 'cfg-key', 'X-Tenant': 'tenant-2' },
    });
    await buildStreamableHttpTransport(cfg);
    const configuredFetch = getLastTransportFetch(
      StreamableHTTPClientTransport as unknown as jest.Mock,
    );

    await configuredFetch('http://localhost:1234/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });

    const init = fetchSpy.mock.calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers['X-API-Key']).toBe('cfg-key');
    expect(headers['X-Tenant']).toBe('tenant-2');
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('服务器 extraCa 内联 PEM 非法时给出可读错误', async () => {
    const cfg = makeConfig({
      transport: 'sse',
      baseUrl: 'https://localhost:1234/sse',
      extraCa: '-----BEGIN CERTIFICATE-----\nnot-a-real-cert\n-----END CERTIFICATE-----',
    });
    await expect(buildSseTransport(cfg)).rejects.toThrow(/PEM/);
  });

  it('服务器 extraCa 文件路径合法时构建成功', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-server-ca-'));
    const caPath = path.join(dir, 'server-ca.pem');
    fs.writeFileSync(caPath, tls.rootCertificates[0], 'utf8');
    try {
      const cfg = makeConfig({
        transport: 'sse',
        baseUrl: 'https://localhost:1234/sse',
        extraCa: caPath,
      });
      const t = await buildSseTransport(cfg);
      expect(t).toBeDefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('远程 transport 自定义 CA', () => {
  let originalEnv: string | undefined;

  beforeEach(() => {
    originalEnv = process.env.NODE_EXTRA_CA_CERTS;
    delete process.env.NODE_EXTRA_CA_CERTS;
    __resetMcpExtraCaCache();
  });

  afterEach(() => {
    if (originalEnv === undefined) delete process.env.NODE_EXTRA_CA_CERTS;
    else process.env.NODE_EXTRA_CA_CERTS = originalEnv;
    __resetMcpExtraCaCache();
  });

  it('合法 CA 文件可构建 SSE transport', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-transport-ca-'));
    const caPath = path.join(dir, 'ca.pem');
    fs.writeFileSync(caPath, tls.rootCertificates[0], 'utf8');
    process.env.NODE_EXTRA_CA_CERTS = caPath;
    try {
      const cfg = makeConfig({ transport: 'sse', baseUrl: 'https://localhost:1234/sse' });
      const t = await buildSseTransport(cfg);
      expect(t).toBeDefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('非法 CA 路径让构建失败且给出可读错误', async () => {
    process.env.NODE_EXTRA_CA_CERTS = path.join(os.tmpdir(), 'missing-mcp-ca.pem');
    const cfg = makeConfig({
      transport: 'streamableHttp',
      baseUrl: 'https://localhost:1234/mcp',
    });
    await expect(buildStreamableHttpTransport(cfg)).rejects.toThrow(/自定义 CA 文件不存在/);
  });
});

describe('createTransport 入口', () => {
  beforeEach(() => {
    (StdioClientTransport as unknown as jest.Mock).mockClear();
  });

  it('typeOverride 覆盖 config.transport', async () => {
    const cfg = makeConfig({ transport: 'sse', baseUrl: 'http://localhost:1234/mcp' });
    const t = await createTransport({ config: cfg, typeOverride: 'streamableHttp' });
    expect(t).toBeDefined();
  });

  it('默认使用 config.transport', async () => {
    const cfg = makeConfig({ transport: 'sse', baseUrl: 'http://localhost:1234/sse' });
    const t = await createTransport({ config: cfg });
    expect(t).toBeDefined();
  });

  it('inMemory 调用 BuiltinMcpRegistry.getClientTransport', async () => {
    const cfg = makeConfig({ transport: 'inMemory', builtinId: 'builtin-x' });
    const t = await createTransport({ config: cfg });
    expect(t).toEqual({ __inMemory: true });
  });

  it('inMemory 缺失 builtinId 抛错', async () => {
    const cfg = makeConfig({ transport: 'inMemory' });
    cfg.builtinId = undefined;
    await expect(createTransport({ config: cfg })).rejects.toThrow(/builtinId/);
  });

  it('不支持的类型抛错', async () => {
    const cfg = makeConfig();
    cfg.transport = 'unknown' as unknown as McpServerConfig['transport'];
    await expect(createTransport({ config: cfg })).rejects.toThrow(/不支持的传输类型/);
  });

  it('stdio 建连 signal 已中止时抛 AbortError 且不构造 transport', async () => {
    const cfg = makeConfig({ transport: 'stdio', command: 'npx' });
    const controller = new AbortController();
    controller.abort();
    await expect(
      createTransport({
        config: cfg,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(StdioClientTransport).not.toHaveBeenCalled();
  });
});

describe('runTransportFallback 降级重试', () => {
  it('candidates 为 null 时仅尝试一次', async () => {
    const attempt = jest.fn().mockResolvedValue('ok');
    const result = await runTransportFallback(null, attempt, () => false);
    expect(result).toBe('ok');
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(attempt).toHaveBeenCalledWith(undefined);
  });

  it('candidates 为空数组时仅尝试一次', async () => {
    const attempt = jest.fn().mockResolvedValue('ok');
    const result = await runTransportFallback([], attempt, () => false);
    expect(result).toBe('ok');
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('第一个候选成功时不重试', async () => {
    const attempt = jest.fn().mockResolvedValue('first');
    const result = await runTransportFallback(['sse', 'streamableHttp'], attempt, () => true);
    expect(result).toBe('first');
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(attempt).toHaveBeenCalledWith('sse');
  });

  it('第一个失败可降级时重试第二个', async () => {
    const attempt = jest
      .fn()
      .mockRejectedValueOnce(new Error('fail-1'))
      .mockResolvedValueOnce('second');
    const result = await runTransportFallback(
      ['sse', 'streamableHttp'],
      attempt,
      () => true,
    );
    expect(result).toBe('second');
    expect(attempt).toHaveBeenCalledTimes(2);
    expect(attempt).toHaveBeenNthCalledWith(1, 'sse');
    expect(attempt).toHaveBeenNthCalledWith(2, 'streamableHttp');
  });

  it('第一个失败不可降级时直接抛出', async () => {
    const attempt = jest.fn().mockRejectedValue(new Error('non-fallback'));
    await expect(
      runTransportFallback(['sse', 'streamableHttp'], attempt, () => false),
    ).rejects.toThrow('non-fallback');
    expect(attempt).toHaveBeenCalledTimes(1);
  });

  it('所有候选都失败时抛出最后一个错误', async () => {
    const attempt = jest
      .fn()
      .mockRejectedValueOnce(new Error('fail-1'))
      .mockRejectedValueOnce(new Error('fail-2'));
    await expect(
      runTransportFallback(['sse', 'streamableHttp'], attempt, () => true),
    ).rejects.toThrow('fail-2');
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('结合 isTransportFallbackError:SseError 405 触发降级', async () => {
    const attempt = jest
      .fn()
      .mockRejectedValueOnce(makeSseError(405))
      .mockResolvedValueOnce('recovered');
    const result = await runTransportFallback(
      ['sse', 'streamableHttp'],
      attempt,
      isTransportFallbackError,
    );
    expect(result).toBe('recovered');
    expect(attempt).toHaveBeenCalledTimes(2);
  });

  it('结合 isTransportFallbackError:401 不触发降级', async () => {
    const attempt = jest.fn().mockRejectedValue(makeSseError(401));
    await expect(
      runTransportFallback(['sse', 'streamableHttp'], attempt, isTransportFallbackError),
    ).rejects.toThrow();
    expect(attempt).toHaveBeenCalledTimes(1);
  });
});

describe('finishAuth OAuth 辅助', () => {
  it('transport 支持 finishAuth 时调用', async () => {
    const finishAuthMock = jest.fn().mockResolvedValue(undefined);
    const transport = { finishAuth: finishAuthMock } as unknown as Parameters<
      typeof finishAuth
    >[0];
    await finishAuth(transport, 'auth-code-123');
    expect(finishAuthMock).toHaveBeenCalledWith('auth-code-123');
  });

  it('transport 不支持 finishAuth 时抛错', async () => {
    const transport = {} as Parameters<typeof finishAuth>[0];
    await expect(finishAuth(transport, 'code')).rejects.toThrow(/finishAuth/);
  });

  it('OAUTH_CALLBACK_TIMEOUT_MS 为 5 分钟', () => {
    expect(OAUTH_CALLBACK_TIMEOUT_MS).toBe(300_000);
  });
});
