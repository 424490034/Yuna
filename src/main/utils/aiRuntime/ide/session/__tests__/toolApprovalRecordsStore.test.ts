// info 审批记录持久化单测：JSONL 追加、读取后回放

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { sessionFilePath, type SessionThreadMeta } from '../sessionStoreCore';
import {
  appendToolApprovalRequested,
  appendToolApprovalResolved,
  loadToolApprovalReplay,
} from '../toolApprovalRecordsStore';

// info 测试上下文（临时会话根 + 线程元数据）
async function createStoreContext(): Promise<{
  root: string;
  meta: SessionThreadMeta;
  threadId: string;
}> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tool-approval-records-'));
  return {
    root,
    meta: { workspaceKey: 'ws', title: '审批记录', createdAt: 1000 },
    threadId: 'thread-approval',
  };
}

describe('审批记录持久化', () => {
  it('追加请求与通过结算后可按会话回放', async () => {
    const ctx = await createStoreContext();
    try {
      const requested = await appendToolApprovalRequested({
        ...ctx,
        event: {
          approvalId: 'ta-1',
          threadId: ctx.threadId,
          toolName: 'run_command',
          command: 'pnpm test',
          requestedAt: 1000,
        },
      });
      const resolved = await appendToolApprovalResolved({
        ...ctx,
        event: {
          approvalId: 'ta-1',
          threadId: ctx.threadId,
          toolName: 'run_command',
          approved: true,
          outcome: 'approved',
          resolvedAt: 1200,
        },
      });

      expect(requested.ok).toBe(true);
      expect(resolved.ok).toBe(true);

      const replay = await loadToolApprovalReplay(ctx);
      expect(replay).toHaveLength(1);
      expect(replay[0]).toMatchObject({
        approvalId: 'ta-1',
        status: 'approved',
        approved: true,
        command: 'pnpm test',
      });
    } finally {
      await fs.rm(ctx.root, { recursive: true, force: true });
    }
  });

  it('仅追加请求时回放为 pending（重启后可识别未结算审批）', async () => {
    const ctx = await createStoreContext();
    try {
      await appendToolApprovalRequested({
        ...ctx,
        event: {
          approvalId: 'ta-pending',
          threadId: ctx.threadId,
          toolName: 'write_file',
          path: 'src/a.ts',
          requestedAt: 2000,
        },
      });

      const replay = await loadToolApprovalReplay(ctx);
      expect(replay[0]).toMatchObject({
        approvalId: 'ta-pending',
        toolName: 'write_file',
        path: 'src/a.ts',
        status: 'pending',
        approved: null,
      });
    } finally {
      await fs.rm(ctx.root, { recursive: true, force: true });
    }
  });

  it('缺失会话文件时追加记录会自动建文件', async () => {
    const ctx = await createStoreContext();
    try {
      const file = sessionFilePath({
        root: ctx.root,
        workspaceKey: ctx.meta.workspaceKey,
        threadId: ctx.threadId,
      });
      await expect(fs.access(file)).rejects.toBeDefined();

      await appendToolApprovalRequested({
        ...ctx,
        event: {
          approvalId: 'ta-new',
          threadId: ctx.threadId,
          toolName: 'run_command',
          requestedAt: 3000,
        },
      });

      await expect(fs.access(file)).resolves.toBeUndefined();
      const replay = await loadToolApprovalReplay(ctx);
      expect(replay.map((item) => item.approvalId)).toEqual(['ta-new']);
    } finally {
      await fs.rm(ctx.root, { recursive: true, force: true });
    }
  });
});
