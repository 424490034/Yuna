/**
 * 步骤进度 entry 单测：载荷回放、断点折叠、旧会话兼容与落盘往返。
 */

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  readTaskStepProgress,
  TASK_STEPS_PROGRESS_TYPE,
  TASK_STEPS_PROGRESS_VERSION,
  type SessionEntry,
} from '../sessionEntriesCore';
import { appendCustomEntry, readSessionEntries } from '../sessionStoreCore';

/** 构造步骤进度 custom entry */
function progressEntry(
  id: string,
  data: Record<string, unknown>,
  parentId?: string,
): SessionEntry {
  return {
    id,
    ...(parentId !== undefined ? { parentId } : {}),
    timestamp: Number(id.replace(/\D/g, '')) || 1,
    kind: 'custom',
    data,
  };
}

describe('readTaskStepProgress', () => {
  it('旧会话无进度 entry 时返回 undefined（新运行兼容）', () => {
    const entries: SessionEntry[] = [
      { id: 'm1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: 'hi' },
    ];
    expect(readTaskStepProgress(entries)).toBeUndefined();
  });

  it('折叠首条 prompts 与后续 sent 增量记录', () => {
    const entries: SessionEntry[] = [
      progressEntry('p1', {
        type: TASK_STEPS_PROGRESS_TYPE,
        version: TASK_STEPS_PROGRESS_VERSION,
        prompts: ['a', 'b', 'c'],
        sent: 0,
      }),
      progressEntry('p2', {
        type: TASK_STEPS_PROGRESS_TYPE,
        version: TASK_STEPS_PROGRESS_VERSION,
        sent: 1,
        sentStepIds: ['a'],
      }),
      progressEntry('p3', {
        type: TASK_STEPS_PROGRESS_TYPE,
        version: TASK_STEPS_PROGRESS_VERSION,
        sent: 2,
        sentStepIds: ['a', 'b'],
      }),
    ];
    expect(readTaskStepProgress(entries)).toEqual({
      prompts: ['a', 'b', 'c'],
      sent: 2,
      sentStepIds: ['a', 'b'],
    });
  });

  it('忽略畸形载荷并保留最近一条合法记录', () => {
    const entries: SessionEntry[] = [
      progressEntry('p1', {
        type: TASK_STEPS_PROGRESS_TYPE,
        version: TASK_STEPS_PROGRESS_VERSION,
        prompts: ['a', 'b'],
        sent: 1,
      }),
      progressEntry('bad1', {
        type: TASK_STEPS_PROGRESS_TYPE,
        version: TASK_STEPS_PROGRESS_VERSION,
        prompts: ['x', 1],
        sent: 1,
      }),
      { id: 'bad2', parentId: 'p1', timestamp: 3, kind: 'custom', data: { type: 'other' } },
    ];
    const progress = readTaskStepProgress(entries);
    expect(progress?.prompts).toEqual(['a', 'b']);
    expect(progress?.sent).toBe(1);
  });

  it('旧记录只有 sent 计数时仍可回放（sentStepIds 缺省）', () => {
    const entries: SessionEntry[] = [
      progressEntry('p1', {
        type: TASK_STEPS_PROGRESS_TYPE,
        version: TASK_STEPS_PROGRESS_VERSION,
        prompts: ['a', 'b', 'c', 'd'],
        sent: 3,
      }),
    ];
    const progress = readTaskStepProgress(entries);
    expect(progress).toEqual({ prompts: ['a', 'b', 'c', 'd'], sent: 3 });
  });

  it('sent 越界时钳制到步骤总数', () => {
    const entries: SessionEntry[] = [
      progressEntry('p1', {
        type: TASK_STEPS_PROGRESS_TYPE,
        version: TASK_STEPS_PROGRESS_VERSION,
        prompts: ['a', 'b'],
        sent: 9,
        sentStepIds: ['a', 'b', 'ghost'],
      }),
    ];
    expect(readTaskStepProgress(entries)?.sent).toBe(2);
  });
});

describe('步骤进度落盘往返', () => {
  it('appendCustomEntry 写入后可按会话分支回放', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'task-steps-progress-'));
    const meta = { workspaceKey: 'ws', title: '步骤图', createdAt: 1 };
    try {
      await appendCustomEntry({
        root,
        meta,
        threadId: 't1',
        data: {
          type: TASK_STEPS_PROGRESS_TYPE,
          version: TASK_STEPS_PROGRESS_VERSION,
          prompts: ['a', 'b'],
          sent: 0,
        },
      });
      await appendCustomEntry({
        root,
        meta,
        threadId: 't1',
        data: {
          type: TASK_STEPS_PROGRESS_TYPE,
          version: TASK_STEPS_PROGRESS_VERSION,
          sent: 1,
          sentStepIds: ['a'],
        },
      });
      const file = path.join(root, 'ws', 't1.jsonl');
      const entries = await readSessionEntries(file);
      expect(readTaskStepProgress(entries)).toEqual({
        prompts: ['a', 'b'],
        sent: 1,
        sentStepIds: ['a'],
      });
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
