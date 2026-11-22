import { createEvalToolBridge } from '../evalToolBridgeCore';
import { createEvalToolPolicy } from '../evalToolPolicyCore';
import {
  createCountingHandler,
  createEvalToolBridgeWorkspace,
  createReadHandler,
  createWriteHandler,
  expectFailure,
  expectSuccess,
} from './helpers/evalToolBridgeTestUtils';
import type { EvalToolBridgeWorkspace } from './helpers/evalToolBridgeTestUtils';

// 测试工作目录
let workspace: EvalToolBridgeWorkspace;
// 目录路径
let root = '';

// 每个用例前创建隔离目录
beforeEach(() => {
  workspace = createEvalToolBridgeWorkspace();
  root = workspace.root;
});

// 每个用例后清理目录
afterEach(() => {
  workspace.cleanup();
});

describe('evalToolBridgePolicy', () => {
  it('默认禁用时拒绝所有工具', async () => {
    const bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: createReadHandler(root) } },
      policy: createEvalToolPolicy({ rootDir: root }),
    });

    expect(expectFailure(await bridge.call({ tool: 'read', path: 'note.txt' })).code).toBe(
      'disabled',
    );
  });

  it('只读模式拒绝写操作且不执行处理器', async () => {
    const counter = { calls: 0 };
    const bridge = createEvalToolBridge({
      registry: { edit: { operation: 'write', run: createCountingHandler(counter) } },
      policy: createEvalToolPolicy({
        enabled: true,
        allowedTools: ['edit'],
        rootDir: root,
        readOnly: true,
      }),
    });

    expect(expectFailure(await bridge.call({ tool: 'edit', path: 'note.txt' })).code).toBe(
      'read-only',
    );
    expect(counter.calls).toBe(0);
  });

  it('拒绝允许列表之外的工具', async () => {
    const bridge = createEvalToolBridge({
      registry: { edit: { operation: 'write', run: createWriteHandler(root) } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });

    expect(expectFailure(await bridge.call({ tool: 'edit', path: 'note.txt' })).code).toBe(
      'tool-not-allowed',
    );
  });

  it('拒绝逃逸作用域的路径且不执行处理器', async () => {
    const counter = { calls: 0 };
    const bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: createCountingHandler(counter) } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });

    expect(expectFailure(await bridge.call({ tool: 'read', path: '../outside.txt' })).code).toBe(
      'path-outside-scope',
    );
    expect(counter.calls).toBe(0);
  });

  it('拒绝网络操作', async () => {
    const bridge = createEvalToolBridge({
      registry: { fetch: { operation: 'network', run: () => 'data' } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['fetch'], rootDir: root }),
    });

    expect(expectFailure(await bridge.call({ tool: 'fetch' })).code).toBe('network-denied');
  });

  it('拒绝命令执行', async () => {
    const bridge = createEvalToolBridge({
      registry: { bash: { operation: 'execute', run: () => 'done' } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['bash'], rootDir: root }),
    });

    expect(expectFailure(await bridge.call({ tool: 'bash', command: 'echo hi' })).code).toBe(
      'command-denied',
    );
  });

  it('达到调用上限后拒绝', async () => {
    const counter = { calls: 0 };
    const bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: createCountingHandler(counter) } },
      policy: createEvalToolPolicy({
        enabled: true,
        allowedTools: ['read'],
        rootDir: root,
        maxCalls: 2,
      }),
    });

    expectSuccess(await bridge.call({ tool: 'read' }));
    expectSuccess(await bridge.call({ tool: 'read' }));
    expect(expectFailure(await bridge.call({ tool: 'read' })).code).toBe('call-limit-exceeded');
    expect(counter.calls).toBe(2);
  });

  it('拒绝未知工具并写入审计', async () => {
    const bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: createReadHandler(root) } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });

    expect(expectFailure(await bridge.call({ tool: 'missing' })).code).toBe('unknown-tool');
    expect(bridge.auditRecords()[0]).toMatchObject({
      tool: 'missing',
      decision: 'unknown-tool',
      allowed: false,
      outcome: 'denied',
    });
  });

  it('拒绝格式错误的参数', async () => {
    const counter = { calls: 0 };
    const bridge = createEvalToolBridge({
      registry: {
        read: {
          operation: 'read',
          validate: (args) => typeof args.path === 'string' || 'path 必须是字符串',
          run: createCountingHandler(counter),
        },
      },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });

    expect(expectFailure(await bridge.call({ tool: 'read', args: {} })).code).toBe(
      'invalid-arguments',
    );
    expect(
      expectFailure(
        await bridge.call({
          tool: 'read',
          args: [] as unknown as Record<string, unknown>,
        }),
      ).code,
    ).toBe('invalid-arguments');
    expect(counter.calls).toBe(0);
  });
});
