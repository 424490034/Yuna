import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { createEvalApprovalLedger } from '../evalApprovalCore';
import { createEvalToolBridge } from '../evalToolBridgeCore';
import type {
  EvalApprovalRequest,
  EvalToolBridgeFailure,
  EvalToolBridgeResult,
  EvalToolBridgeSuccess,
  EvalToolHandler,
  EvalToolHandlerContext,
  EvalToolRegistryEntry,
} from '../evalToolBridgeTypes';
import { createEvalToolPolicy } from '../evalToolPolicyCore';

// 临时工作目录
let root = '';

// 每个用例前创建隔离目录
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'eval-tool-bridge-'));
  writeFileSync(join(root, 'note.txt'), 'hello-bridge', 'utf8');
});

// 每个用例后清理目录
afterEach(() => {
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

// 断言成功并返回结果
function expectSuccess(result: EvalToolBridgeResult): EvalToolBridgeSuccess {
  if (!result.ok) {
    throw new Error(`预期成功，实际失败: ${result.code} ${result.error}`);
  }
  return result;
}

// 断言失败并返回结果
function expectFailure(result: EvalToolBridgeResult): EvalToolBridgeFailure {
  if (result.ok) {
    throw new Error('预期失败，实际成功');
  }
  return result;
}

// 真实文件读取处理器
function readHandler(context: EvalToolHandlerContext): string {
  if (!context.path) {
    throw new Error('缺少读取路径');
  }
  return readFileSync(resolve(root, context.path), 'utf8');
}

// 真实文件写入处理器
function writeHandler(context: EvalToolHandlerContext): string {
  if (!context.path) {
    throw new Error('缺少写入路径');
  }
  writeFileSync(resolve(root, context.path), String(context.args.content ?? ''), 'utf8');
  return 'written';
}

// 构造带调用计数的处理器
function createCountingHandler(counter: { calls: number }): EvalToolHandler {
  return () => {
    counter.calls += 1;
    return 'ok';
  };
}

describe('evalToolBridgeCore', () => {
  it('放行只读调用并记录审计', async () => {
    const bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: readHandler } },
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
      ['read', { operation: 'read', run: readHandler }],
    ]);
    const bridge = createEvalToolBridge({
      registry,
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });

    expect(expectSuccess(await bridge.call({ tool: 'read', path: 'note.txt' })).value).toBe(
      'hello-bridge',
    );
  });

  it('默认禁用时拒绝所有工具', async () => {
    const bridge = createEvalToolBridge({
      registry: { read: { operation: 'read', run: readHandler } },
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
      registry: { edit: { operation: 'write', run: writeHandler } },
      policy: createEvalToolPolicy({ enabled: true, allowedTools: ['read'], rootDir: root }),
    });

    expect(expectFailure(await bridge.call({ tool: 'edit', path: 'note.txt' })).code).toBe(
      'tool-not-allowed',
    );
  });

  it('审批回调通过后执行真实写入', async () => {
    const approvals: EvalApprovalRequest[] = [];
    const bridge = createEvalToolBridge({
      registry: { edit: { operation: 'write', run: writeHandler } },
      policy: createEvalToolPolicy({
        enabled: true,
        allowedTools: ['edit'],
        rootDir: root,
        requireApproval: true,
      }),
      approval: (request) => {
        approvals.push(request);
        return true;
      },
    });

    const result = expectSuccess(
      await bridge.call({
        tool: 'edit',
        path: 'note.txt',
        args: { content: 'approved' },
        requestId: 'req-1',
      }),
    );

    expect(result.value).toBe('written');
    expect(readFileSync(join(root, 'note.txt'), 'utf8')).toBe('approved');
    expect(approvals).toHaveLength(1);
    expect(approvals[0]).toMatchObject({ tool: 'edit', operation: 'write', requestId: 'req-1' });
  });

  it('审批回调拒绝时不执行处理器', async () => {
    const counter = { calls: 0 };
    const bridge = createEvalToolBridge({
      registry: { edit: { operation: 'write', run: createCountingHandler(counter) } },
      policy: createEvalToolPolicy({
        enabled: true,
        allowedTools: ['edit'],
        rootDir: root,
        requireApproval: true,
      }),
      approval: () => false,
    });

    expect(expectFailure(await bridge.call({ tool: 'edit', path: 'note.txt' })).code).toBe(
      'approval-denied',
    );
    expect(counter.calls).toBe(0);
  });

  it('审批账本提供一次性审批', async () => {
    const ledger = createEvalApprovalLedger({ idFactory: () => 'req-once' });
    ledger.request({ tool: 'edit' });
    ledger.approve('req-once');
    const bridge = createEvalToolBridge({
      registry: { edit: { operation: 'write', run: writeHandler } },
      policy: createEvalToolPolicy({
        enabled: true,
        allowedTools: ['edit'],
        rootDir: root,
        requireApproval: true,
      }),
      ledger,
    });

    expect(
      expectSuccess(
        await bridge.call({
          tool: 'edit',
          path: 'note.txt',
          args: { content: 'once' },
          requestId: 'req-once',
        }),
      ).value,
    ).toBe('written');
    expect(
      expectFailure(
        await bridge.call({
          tool: 'edit',
          path: 'note.txt',
          args: { content: 'twice' },
          requestId: 'req-once',
        }),
      ).code,
    ).toBe('approval-required');
  });

  it('审批账本过期后拒绝调用', async () => {
    let clock = 1000;
    const ledger = createEvalApprovalLedger({
      ttlMs: 50,
      now: () => clock,
      idFactory: () => 'req-expired',
    });
    ledger.request({ tool: 'edit' });
    ledger.approve('req-expired');
    clock += 60;
    const bridge = createEvalToolBridge({
      registry: { edit: { operation: 'write', run: writeHandler } },
      policy: createEvalToolPolicy({
        enabled: true,
        allowedTools: ['edit'],
        rootDir: root,
        requireApproval: true,
      }),
      ledger,
    });

    expect(
      expectFailure(
        await bridge.call({
          tool: 'edit',
          path: 'note.txt',
          args: { content: 'late' },
          requestId: 'req-expired',
        }),
      ).code,
    ).toBe('approval-denied');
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
      registry: { read: { operation: 'read', run: readHandler } },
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
