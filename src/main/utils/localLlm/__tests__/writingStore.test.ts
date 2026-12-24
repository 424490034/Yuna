/**
 * WritingStore 测试：创建项目、读取、保存大纲与场景正文、更新与删除。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WritingStore } from '../writingStore';

describe('WritingStore', () => {
  it('创建项目并读写大纲、场景正文、标题与模型', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-store-'));
    try {
      const store = new WritingStore(root);
      const project = await store.create('灯塔');
      expect(project.title).toBe('灯塔');
      const state = await store.get(project.id);
      expect(state.outline.chapters).toHaveLength(1);
      const scene = state.outline.chapters[0].scenes[0];
      expect(scene.title).toBe('场景 1');
      expect(state.texts[scene.id]).toBe('');

      await store.saveSceneText(project.id, scene.id, '夜色里，灯塔亮着。');
      state.outline.chapters[0].scenes[0].beats = '主角来到灯塔';
      state.outline.chapters[0].scenes[0].status = 'draft';
      await store.saveOutline(project.id, state.outline);
      await store.updateProject(project.id, { title: '灯塔（修订）', modelId: 'model-a' });

      const fresh = await store.get(project.id);
      expect(fresh.project.title).toBe('灯塔（修订）');
      expect(fresh.project.modelId).toBe('model-a');
      expect(fresh.outline.chapters[0].scenes[0].beats).toBe('主角来到灯塔');
      expect(fresh.outline.chapters[0].scenes[0].status).toBe('draft');
      expect(fresh.texts[scene.id]).toBe('夜色里，灯塔亮着。');

      const list = await store.list();
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({
        id: project.id,
        title: '灯塔（修订）',
        chapterCount: 1,
        sceneCount: 1,
      });
      expect(list[0].wordCount).toBeGreaterThan(0);

      await store.delete(project.id);
      await expect(store.get(project.id)).rejects.toThrow('没有找到');
      expect(await store.list()).toEqual([]);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('设定集条目可新建、保存、读取与删除', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-store-'));
    try {
      const store = new WritingStore(root);
      const project = await store.create('灯塔');
      const created = await store.createBibleEntry(project.id, 'Wren', 'character');
      expect(created.name).toBe('Wren');
      expect(created.kind).toBe('character');

      const saved = await store.saveBibleEntry(project.id, {
        ...created,
        aliases: ['The lamplighter'],
        triggers: ['lighthouse'],
        priority: 80,
        always: true,
        body: 'A stubborn young lamplighter.',
      });
      expect(saved.aliases).toEqual(['The lamplighter']);
      expect(saved.always).toBe(true);

      const state = await store.get(project.id);
      expect(state.bible).toHaveLength(1);
      expect(state.bible[0]).toMatchObject({
        name: 'Wren',
        kind: 'character',
        priority: 80,
        body: 'A stubborn young lamplighter.',
      });

      await store.deleteBibleEntry(project.id, created.id);
      expect(await store.listBible(project.id)).toEqual([]);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('状态事实可新增、结束与删除', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-store-'));
    try {
      const store = new WritingStore(root);
      const project = await store.create('灯塔');
      const state = await store.get(project.id);
      const sceneId = state.outline.chapters[0].scenes[0].id;
      const fact = await store.addStateFact(project.id, {
        entity: 'wren',
        kind: 'location',
        value: 'Lighthouse',
        about: null,
        from: sceneId,
        until: null,
      });
      expect((await store.get(project.id)).state).toHaveLength(1);
      await store.endStateFact(project.id, fact.id, sceneId);
      expect((await store.readState(project.id))[0].until).toBe(sceneId);
      await store.deleteStateFact(project.id, fact.id);
      expect(await store.readState(project.id)).toEqual([]);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('保存正文时生成历史快照并可恢复', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-store-'));
    try {
      const store = new WritingStore(root);
      const project = await store.create('灯塔');
      const state = await store.get(project.id);
      const sceneId = state.outline.chapters[0].scenes[0].id;
      await store.saveSceneText(project.id, sceneId, 'v1');
      await store.saveSceneText(project.id, sceneId, 'v2');
      const history = await store.listSceneHistory(project.id, sceneId);
      expect(history.length).toBeGreaterThan(0);
      const oldest = history[history.length - 1];
      const restored = await store.restoreSceneHistory(project.id, sceneId, oldest.snapshot);
      expect(restored).toBe('v1');
      expect((await store.get(project.id)).texts[sceneId]).toBe('v1');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('guided 状态可读写并包含在项目状态中', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-store-'));
    try {
      const store = new WritingStore(root);
      const project = await store.create('灯塔');
      const initial = await store.readGuided(project.id);
      expect(initial.step).toBe('settings');
      const saved = await store.saveGuided(project.id, {
        ...initial,
        step: 'chapters',
        settings: { ...initial.settings, genre: 'Fantasy' },
      });
      expect(saved.step).toBe('chapters');
      expect((await store.get(project.id)).guided.settings.genre).toBe('Fantasy');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('删除项目移入回收站，可恢复或彻底删除', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-store-'));
    try {
      const store = new WritingStore(root);
      const project = await store.create('灯塔');
      await store.delete(project.id);
      expect(await store.list()).toEqual([]);
      const trash = await store.listTrash();
      expect(trash).toHaveLength(1);
      expect(trash[0].projectId).toBe(project.id);
      const restored = await store.restoreTrash(trash[0].id);
      expect(restored.id).toBe(project.id);
      expect(await store.list()).toHaveLength(1);
      await store.delete(project.id);
      const again = await store.listTrash();
      await store.purgeTrash(again[0].id);
      expect(await store.listTrash()).toEqual([]);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('风格说明可保存并随项目状态返回', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-store-'));
    try {
      const store = new WritingStore(root);
      const project = await store.create('灯塔');
      expect(await store.readStyle(project.id)).toBe('');
      await store.saveStyle(project.id, '短句，克制。');
      expect(await store.readStyle(project.id)).toBe('短句，克制。');
      expect((await store.get(project.id)).style).toBe('短句，克制。');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('导出全书写入 exports 目录', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-store-'));
    try {
      const store = new WritingStore(root);
      const project = await store.create('灯塔');
      const state = await store.get(project.id);
      const sceneId = state.outline.chapters[0].scenes[0].id;
      await store.saveSceneText(project.id, sceneId, '夜色里，灯塔亮了。');
      const result = await store.exportBook(project.id, 'markdown');
      expect(result.words).toBeGreaterThan(0);
      const text = await fs.promises.readFile(result.path, 'utf8');
      expect(text).toContain('# 灯塔');
      expect(text).toContain('夜色里，灯塔亮了。');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('检查发现可忽略并持久化', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-store-'));
    try {
      const store = new WritingStore(root);
      const project = await store.create('灯塔');
      const state = await store.get(project.id);
      const sceneId = state.outline.chapters[0].scenes[0].id;
      await store.saveCheckResult(project.id, {
        sceneId,
        checkedAt: 1,
        findings: [
          { type: 'other', quote: 'q', problem: 'p', conflictsWith: '', suggestion: '' },
          { type: 'other', quote: 'q2', problem: 'p2', conflictsWith: '', suggestion: '' },
        ],
      });
      const next = await store.dismissCheckFinding(project.id, sceneId, 0);
      expect(next?.findings[0].dismissed).toBe(true);
      const checks = await store.readChecks(project.id);
      expect(checks[sceneId].findings[0].dismissed).toBe(true);
      expect(checks[sceneId].findings[1].dismissed).toBeUndefined();
      expect(await store.dismissCheckFinding(project.id, sceneId, 9)).toBeNull();
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
