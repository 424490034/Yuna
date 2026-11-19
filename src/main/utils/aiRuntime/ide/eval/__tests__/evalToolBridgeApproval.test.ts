import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { createEvalApprovalLedger } from '../evalApprovalCore';
import { createEvalToolBridge } from '../evalToolBridgeCore';
import type { EvalApprovalRequest } from '../evalToolBridgeTypes';
import { createEvalToolPolicy } from '../evalToolPolicyCore';
import {
  createCountingHandler,
  createEvalToolBridgeWorkspace,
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

describe('evalToolBridgeApproval', () => {
  it('审批回调通过后执行真实写入', async () => {
    const approvals: EvalApprovalRequest[] = [];
    const bridge = createEvalToolBridge({
      registry: { edit: { operation: 'write', run: createWriteHandler(root) } },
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
      registry: { edit: { operation: 'write', run: createWriteHandler(root) } },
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
      registry: { edit: { operation: 'write', run: createWriteHandler(root) } },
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
});
