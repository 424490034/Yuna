/**
 * WritingStore 外部改动检测测试：直写文件后 get 报变化，自身保存后不报。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WritingStore } from '../writingStore';

describe('WritingStore 外部改动检测', () => {
  it('首次读取无标记，外部写场景后标记，自身保存后清除', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-change-'));
    try {
      const store = new WritingStore(root);
      const project = await store.create('灯塔');
      const first = await store.get(project.id);
      expect(first.changed).toBeUndefined();
      const scene = first.outline.chapters[0].scenes[0];
      const sceneFile = path.join(
        root,
        project.id,
        'manuscript',
        // 与存储同样的命名：直接用已知 id 规则
        `${scene.id}.md`,
      );
      const exists = await fs.promises
        .stat(sceneFile)
        .then(() => true)
        .catch(() => false);
      if (!exists) {
        // 场景文件可能尚未创建，先由存储写一次再重置基线
        await store.saveSceneText(project.id, scene.id, 'base');
        await store.get(project.id);
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
      // 外部直写
      await fs.promises.mkdir(path.join(root, project.id, 'manuscript'), { recursive: true });
      await fs.promises.writeFile(sceneFile, 'external', 'utf8');
      const second = await store.get(project.id);
      expect(second.changed?.scenes).toContain(scene.id);
      expect(second.texts[scene.id]).toBe('external');
      // 自身保存后不再报
      await store.saveSceneText(project.id, scene.id, 'mine');
      const third = await store.get(project.id);
      expect(third.changed).toBeUndefined();
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
