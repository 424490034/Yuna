/**
 * @jest-environment node
 */
// info L7 ToolExecRuntime 单元测试
// info 覆盖：正常执行、原型链逃逸阻止、require 白名单、超时、工具调用代理、输出序列化

// info mock logger 模块（避免 config.ts / appPath 依赖链）
// info 路径：exec/__tests__/ → 6 个 ../ → utils/ → logger
jest.mock('../../../../../../logger', () => ({
  aiLogger: {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
  },
}));

// info mock tools/index.ts（避免 builtins → WebSearchTool → electron-store 链）
jest.mock('../../../index', () => ({
  getToolRegistry: jest.fn(() => globalRegistryForTest),
}));

// info mock isApprovalGated 模块（避免 toolAdapter / PolicySnapshot 链）
// info ToolCallProxy 已改用异步版 isToolApprovalGated，mock 需同时覆盖同步版（isToolApprovalGated 回退分支用）
// info   - isApprovalGated: 同步版，策略快照查找（gate===undefined 时被 isToolApprovalGated 回调）
// info   - isToolApprovalGated: 异步版，Tool.needsApproval 检查（ToolCallProxy 直接调用）
// info   - logApprovalCheck: 调试日志（isApprovalGated 内部调用，被 mock 避免噪音）
jest.mock('../../../isApprovalGated', () => ({
  isApprovalGated: jest.fn(() => ({ needsApproval: false })),
  isToolApprovalGated: jest.fn(async () => false),
  logApprovalCheck: jest.fn(),
}));

// info mock toolAdapter 全局单例
jest.mock('../../../../toolAdapter', () => ({
  getGlobalPolicySnapshot: () => globalPolicySnapshotForTest,
  setGlobalPolicySnapshot: (snap: unknown) => {
    globalPolicySnapshotForTest = snap;
  },
}));

// info 测试用全局注册表引用
// eslint-disable-next-line prefer-const
let globalRegistryForTest: Record<string, { name: string; namespace: string; tool: { execute: (args: Record<string, unknown>) => unknown | Promise<unknown> } }> = {};

// info 测试用全局 policy snapshot 引用
// eslint-disable-next-line prefer-const
let globalPolicySnapshotForTest: unknown = null;

import { ToolExecRuntime } from '../ToolExecRuntime';

// info 简单内存注册表（代替 ToolRegistry，避免 import 触发依赖链）
class InMemoryRegistry {
  private entries = new Map<string, { name: string; namespace: string; tool: { execute: (args: Record<string, unknown>) => unknown | Promise<unknown> } }>();

  register(entry: { name: string; namespace: string; tool: { execute: (args: Record<string, unknown>) => unknown | Promise<unknown> } }): void {
    this.entries.set(entry.name, entry);
  }

  getByName(name: string) {
    return this.entries.get(name);
  }
}

// info 创建测试用 ToolExecRuntime（注入 mock callProxy 绕过真实模块加载）
function createRuntime(
  registry: InMemoryRegistry,
  options?: { timeoutMs?: number },
): ToolExecRuntime {
  const runtime = new ToolExecRuntime(options);
  // info 注入测试 callback proxy
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (runtime as any).callProxy = {
    handleCallTool: async (
      message: { requestId: string; name: string; params: Record<string, unknown> },
      worker: { postMessage: (msg: unknown) => void },
    ) => {
      const entry = registry.getByName(message.name);
      if (!entry) {
        worker.postMessage({
          type: 'toolError',
          requestId: message.requestId,
          error: `Tool not found: ${message.name}`,
        });
        return;
      }
      if (entry.namespace === 'meta') {
        worker.postMessage({
          type: 'toolError',
          requestId: message.requestId,
          error: '禁止在 tool_exec 沙箱中调用 meta-tools',
        });
        return;
      }
      try {
        const result = await entry.tool.execute(message.params);
        worker.postMessage({
          type: 'toolResult',
          requestId: message.requestId,
          result,
        });
      } catch (err) {
        worker.postMessage({
          type: 'toolError',
          requestId: message.requestId,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    },
  };
  return runtime;
}

describe('L7 ToolExecRuntime', () => {
  let runtime: ToolExecRuntime;

  beforeEach(() => {
    runtime = new ToolExecRuntime({ timeoutMs: 10_000 });
  });

  afterEach(async () => {
    await runtime.dispose();
  });

  // info TC1: 正常执行返回结果
  it('TC1: 正常执行 return 1 + 2', async () => {
    const result = await runtime.run('return 1 + 2', {
      parentToolCallId: 'test',
    });
    expect(result.isError).toBeFalsy();
    expect(result.result).toBe(3);
  });

  // info TC2: process 全局对象被沙箱遮蔽为 undefined
  // info new Function 参数列表显式传入 undefined 覆盖 process，阻止原型链逃逸
  it('TC2: process 全局对象被遮蔽，无法访问', async () => {
    const result = await runtime.run('return typeof process;', {
      parentToolCallId: 'test',
    });
    expect(result.isError).toBeFalsy();
    expect(result.result).toBe('undefined');
  });

  // info TC3: require 白名单外模块被拒绝
  it('TC3: require("fs") 被拒绝', async () => {
    const result = await runtime.run(
      "const fs = require('fs'); return fs;",
      { parentToolCallId: 'test' },
    );
    expect(result.isError).toBe(true);
    expect(result.error).toMatch(/not allowed in tool_exec sandbox/);
  });

  // info TC4: require 白名单模块正常工作
  it('TC4: require("crypto") 可用', async () => {
    const result = await runtime.run(
      "const crypto = require('crypto'); return crypto.createHash('sha256').update('test').digest('hex');",
      { parentToolCallId: 'test' },
    );
    expect(result.result).toBe(
      '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
    );
  });

  // info TC8: 输出为 Function 被拒绝
  it('TC8: return () => {} 被拒绝', async () => {
    const result = await runtime.run('return () => {}', {
      parentToolCallId: 'test',
    });
    expect(result.isError).toBe(true);
    expect(result.error).toMatch(/cannot be a Function/);
  });

  // info TC9: 输出为 Class 实例被拒绝
  it('TC9: return new Foo() 被拒绝', async () => {
    const result = await runtime.run(
      'class Foo { constructor() { this.x = 1; } } return new Foo();',
      { parentToolCallId: 'test' },
    );
    expect(result.isError).toBe(true);
    expect(result.error).toMatch(/cannot be a class instance/);
  });

  // info TC10: TypedArray 可正常序列化
  it('TC10: return new Uint8Array([1,2,3]) 支持', async () => {
    const result = await runtime.run('return new Uint8Array([1, 2, 3])', {
      parentToolCallId: 'test',
    });
    expect(result.isError).toBeFalsy();
    expect(result.result).toBeInstanceOf(Uint8Array);
    expect(Array.from(result.result as Uint8Array)).toEqual([1, 2, 3]);
  });

  // info TC19: 立即抛错被捕获
  it('TC19: throw new Error("test") 被捕获', async () => {
    const result = await runtime.run('throw new Error("test error")', {
      parentToolCallId: 'test',
    });
    expect(result.isError).toBe(true);
    expect(result.error).toBe('test error');
  });

  // info TC12: Worker 复用 — 连续两次调用复用同一 worker
  // info 验证方式：两次调用均成功返回正确结果（池容量 1 + 5min 空闲超时确保复用）
  it('TC12: 连续两次调用复用 worker', async () => {
    const result1 = await runtime.run('let x = 1; return x + 1', {
      parentToolCallId: 'test',
    });
    expect(result1.isError).toBeFalsy();
    expect(result1.result).toBe(2);

    const result2 = await runtime.run('let y = 2; return y + 2', {
      parentToolCallId: 'test',
    });
    expect(result2.isError).toBeFalsy();
    expect(result2.result).toBe(4);
  });

  // info TC21: 循环引用被拒绝
  it('TC21: 循环引用被拒绝', async () => {
    const result = await runtime.run(
      'const obj = { name: "root" }; obj.self = obj; return obj;',
      { parentToolCallId: 'test' },
    );
    expect(result.isError).toBe(true);
    expect(result.error).toMatch(/circular reference/);
  });

  // info TC22: 共享引用正常序列化（同一对象在多处引用）
  it('TC22: 共享引用正常序列化', async () => {
    const result = await runtime.run(
      'const shared = { x: 1 }; return { a: shared, b: shared };',
      { parentToolCallId: 'test' },
    );
    expect(result.isError).toBeFalsy();
    expect(result.result).toEqual({ a: { x: 1 }, b: { x: 1 } });
  });

  // info TC23: 预触发 abortSignal 立即终止执行
  it('TC23: 预触发 abortSignal 立即终止执行', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await runtime.run('return 1 + 1', {
      parentToolCallId: 'test',
      parentAbortSignal: controller.signal,
    });
    expect(result.isError).toBe(true);
    expect(result.error).toMatch(/aborted by parent signal/);
  });

  // info TC25: 原型链 constructor 逃逸被阻止
  it('TC25: [].constructor.constructor 逃逸被阻止', async () => {
    const result = await runtime.run(
      'const Fn = [].constructor.constructor; return Fn("return 1")();',
      { parentToolCallId: 'test' },
    );
    expect(result.isError).toBe(true);
    expect(result.error).toMatch(/constructor is blocked/);
  });

  // info TC26: Object.constructor.constructor 逃逸链被阻止
  it('TC26: Object.constructor.constructor 逃逸被阻止', async () => {
    const result = await runtime.run(
      'const Obj = ({}).constructor; const Fn = Obj.constructor; return Fn("return 1")();',
      { parentToolCallId: 'test' },
    );
    expect(result.isError).toBe(true);
    expect(result.error).toMatch(/Function constructor is blocked/);
  });

  // info TC24: MAX_LOGS 截断
  it('TC24: 超量日志被截断', async () => {
    // info MAX_LOGS 默认 1000，生成 1100 条日志验证截断
    const result = await runtime.run(
      'for (let i = 0; i < 1100; i++) console.log("line " + i); return "done";',
      { parentToolCallId: 'test' },
    );
    expect(result.isError).toBeFalsy();
    expect(result.result).toBe('done');
    expect(result.logs).toBeDefined();
    expect(result.logs!.length).toBeLessThanOrEqual(1000);
  });
});

describe('L7 ToolExecRuntime — 工具调用代理', () => {
  let runtime: ToolExecRuntime;
  let registry: InMemoryRegistry;

  beforeEach(() => {
    registry = new InMemoryRegistry();
    registry.register({
      name: 'testEcho',
      namespace: 'builtin',
      tool: {
        execute: async (args: Record<string, unknown>) => ({
          echo: args,
        }),
      },
    });
    runtime = createRuntime(registry, { timeoutMs: 10_000 });
  });

  afterEach(async () => {
    await runtime.dispose();
  });

  // info TC6: 工具调用通过主进程代理
  it('TC6: tools.invoke 通过 postMessage 代理', async () => {
    const result = await runtime.run(
      "const r = await tools.invoke('testEcho', { msg: 'hello' }); return r;",
      { parentToolCallId: 'test' },
    );
    expect(result.isError).toBeFalsy();
    expect(result.result).toEqual({ echo: { msg: 'hello' } });
  });

  // info TC20: 禁止递归调用 meta-tools
  it('TC20: tools.invoke("tool_exec") 被拒绝', async () => {
    registry.register({
      name: 'tool_exec',
      namespace: 'meta',
      tool: { execute: async () => 'noop' },
    });
    const result = await runtime.run(
      "return await tools.invoke('tool_exec', { code: 'return 1' });",
      { parentToolCallId: 'test' },
    );
    expect(result.isError).toBe(true);
    expect(result.error).toMatch(/禁止在 tool_exec 沙箱中调用 meta-tools/);
  });

  // info 工具不存在时返回错误
  it('工具不存在时返回错误', async () => {
    const result = await runtime.run(
      "return await tools.invoke('notExist', {});",
      { parentToolCallId: 'test' },
    );
    expect(result.isError).toBe(true);
    expect(result.error).toMatch(/Tool not found/);
  });
});

describe('L7 ToolExecRuntime — 超时控制', () => {
  let runtime: ToolExecRuntime;

  afterEach(async () => {
    await runtime?.dispose();
  });

  // info TC5: 超时触发
  it('TC5: while(true) 在 timeoutMs 后被终止', async () => {
    runtime = new ToolExecRuntime({ timeoutMs: 500 });
    const result = await runtime.run('while (true) {}', {
      parentToolCallId: 'test',
    });
    expect(result.isError).toBe(true);
    expect(result.error).toMatch(/timed out after 500ms/);
  }, 10_000);
});
