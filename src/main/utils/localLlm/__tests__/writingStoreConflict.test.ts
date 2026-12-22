/**
 * WritingStore 冲突保存测试：baseHash 失配时不写盘。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkTextHash } from '../../../../shared/localLlm/writingChecks';
import { WritingStore } from '../writingStore';

describe('WritingStore 冲突保存', () => {
  it('磁盘文本变化后带旧 baseHash 保存返回 conflict 且不改文件', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-conflict-'));
    try {
      const store = new WritingStore(root);
      const project = await store.create('灯塔');
      const state = await store.get(project.id);
      const scene = state.outline.chapters[0].scenes[0];
      // 首次保存（磁盘为空，baseHash 为空串哈希）
      const first = await store.saveSceneTextChecked(
        project.id,
        scene.id,
        'v1',
        checkTextHash(''),
      );
      expect(first).toBe('saved');
      // 外部改动磁盘
      await store.saveSceneText(project.id, scene.id, 'external');
      // 带着旧哈希再保存 → 冲突
      const conflict = await store.saveSceneTextChecked(
        project.id,
        scene.id,
        'v2',
        checkTextHash('v1'),
      );
      expect(conflict).toBe('conflict');
      const after = await store.get(project.id);
      expect(after.texts[scene.id]).toBe('external');
      // 不带哈希直接保存仍可写
      expect(await store.saveSceneTextChecked(project.id, scene.id, 'forced')).toBe('saved');
      const final = await store.get(project.id);
      expect(final.texts[scene.id]).toBe('forced');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
