/**
 * 提示词库存储测试：保存、修改、使用次数、删除、导入导出。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PromptStore } from '../promptStore';

describe('PromptStore', () => {
  it('保存、修改、记使用次数、删除、导入导出', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'prompt-store-'));
    try {
      const store = new PromptStore(path.join(root, 'prompts.json'), () => 100);
      const list = await store.save({ title: 'Summarize', text: 'Summarize {{input}}' });
      expect(list).toHaveLength(1);
      const id = list[0].id;
      await store.used(id);
      const updated = await store.save({ id, title: 'Summarize!', text: 'Summarize {{input}}' });
      expect(updated[0]).toMatchObject({ id, title: 'Summarize!', uses: 1 });
      const imported = await store.importText(
        JSON.stringify({ prompts: [{ title: 'New', text: 'hello' }, { title: 'Summarize!', text: 'Summarize {{input}}' }] }),
      );
      expect(imported.added).toBe(1);
      expect(imported.skipped).toBe(1);
      const exported = await store.exportJson();
      expect(exported.count).toBe(2);
      expect(JSON.parse(exported.json).prompts).toHaveLength(2);
      const after = await store.remove(id);
      expect(after.map((p) => p.title)).toEqual(['New']);
      await expect(store.save({ title: '', text: 'x' })).rejects.toThrow();
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
