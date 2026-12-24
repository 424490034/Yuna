/**
 * RE 会话存储测试：创建、字段更新、列表与删除。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ReSessionStore } from '../reSessionStore';

describe('ReSessionStore', () => {
  it('创建、更新字段并列出会话', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 're-store-'));
    try {
      const store = new ReSessionStore(root);
      const created = await store.create('分析程序', 'model-a');
      expect(created.outcome).toBe('unrated');
      expect(created.target).toBe('');
      const updated = await store.patch(created.id, {
        target: 'C:\\samples\\x.exe',
        goal: 'Find the license check',
        outcome: 'partial',
        notes: 'needs more work',
      });
      expect(updated).toMatchObject({
        target: 'C:\\samples\\x.exe',
        goal: 'Find the license check',
        outcome: 'partial',
        notes: 'needs more work',
      });
      const list = await store.list();
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ id: created.id, outcome: 'partial' });
      await store.delete(created.id);
      expect(await store.list()).toEqual([]);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
