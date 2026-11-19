import { createEvalToolBridge } from '../evalToolBridgeCore';
import type { EvalToolRegistryEntry } from '../evalToolBridgeTypes';
import { createEvalToolPolicy } from '../evalToolPolicyCore';
import {
  createEvalToolBridgeWorkspace,
  createReadHandler,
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

describe('evalToolBridgeExecution', () => {
  it('放行只读调用并记录审计', async () => {
    const bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: createReadHandler(root) } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });

    const result = expectSuccess(await bridge.call({ tool: 'read', path: 'note.txt' }));

    expect(result.value).toBe('hello-bridge');
    expect(result.operation).toBe('read');
    const records = bridge.auditRecords();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      tool: 'read',
      operation: 'read',
      decision: 'allowed',
      allowed: true,
      outcome: 'success',
    });
    expect(records[0].durationMs).toBeGreaterThanOrEqual(0);

    records.length = 0;
    expect(bridge.auditRecords()).toHaveLength(1);
  });

  it('支持 Map 形式的注册表', async () => {
    const registry = new Map<string, EvalToolRegistryEntry>([
      ['read', { operation: 'read', run: createReadHandler(root) }],
    ]);
    const bridge = createEvalToolBridge({
      registry,
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });

    expect(expectSuccess(await bridge.call({ tool: 'read', path: 'note.txt' })).value).toBe(
      'hello-bridge',
    );
  });

  it('按单次超时返回结构化失败', async () => {
    const bridge = createEvalToolBridge({
      registry: { slow: { operation: 'read', run: () => new Promise<never>(() => {}) } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['slow'], rootDir: root }),
    });
    const startedAt = Date.now();

    const result = expectFailure(await bridge.call({ tool: 'slow', timeoutMs: 30 }));

    expect(result.code).toBe('timeout');
    expect(Date.now() - startedAt).toBeLessThan(1000);
  });

  it('外部取消信号中止调用', async () => {
    const bridge = createEvalToolBridge({
      registry: { slow: { operation: 'read', run: () => new Promise<never>(() => {}) } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['slow'], rootDir: root }),
    });
    const controller = new AbortController();
    const pending = bridge.call({ tool: 'slow', timeoutMs: 1000, signal: controller.signal });
    setTimeout(() => controller.abort(), 20);

    expect(expectFailure(await pending).code).toBe('aborted');
  });

  it('处理器异常转换为结构化失败', async () => {
    const bridge = createEvalToolBridge({
      registry: {
        boom: {
          operation: 'read',
          run: () => {
            throw new Error('boom');
          },
        },
      },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['boom'], rootDir: root }),
    });

    const result = expectFailure(await bridge.call({ tool: 'boom' }));

    expect(result.code).toBe('handler-error');
    expect(result.error).toContain('boom');
    expect(bridge.auditRecords()[0].outcome).toBe('failure');
  });

  it('限制并发调用数量', async () => {
    let active = 0;
    let maxActive = 0;
    const handler = async (): Promise<string> => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise<void>((resolve) => setTimeout(resolve, 25));
      active -= 1;
      return 'done';
    };
    const bridge = createEvalToolBridge({
      registry: { work: { operation: 'read', run: handler } },
      policy: createEvalToolPolicy({
        enabled: true,
        allowedTools: ['work'],
        rootDir: root,
        maxCalls: 10,
      }),
      maxConcurrent: 2,
    });

    const results = await Promise.all(
      Array.from({ length: 5 }, () => bridge.call({ tool: 'work' })),
    );

    expect(results.every((result) => result.ok)).toBe(true);
    expect(maxActive).toBeLessThanOrEqual(2);
    expect(bridge.auditRecords()).toHaveLength(5);
  });
});
