/**
 * WritingRuns 测试：真实 WritingStore + 假本地模型客户端。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { LocalLlmSnapshot } from '../../../../shared/localLlm/contracts';
import type { WritingJob } from '../../../../shared/localLlm/writing';
import { WritingRuns } from '../writingRuns';
import { WritingStore } from '../writingStore';

// 等待任务结束
async function waitFinished(runs: WritingRuns, projectId: string, jobId: string): Promise<WritingJob> {
  for (let i = 0; i < 300; i += 1) {
    const job = runs.list(projectId).find((item) => item.id === jobId);
    if (job && (job.status === 'done' || job.status === 'error' || job.status === 'stopped')) {
      return job;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('timeout');
}

describe('WritingRuns', () => {
  it('改写场景把当前正文与指令发给模型', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-runs-'));
    try {
      const store = new WritingStore(root);
      const project = await store.create('灯塔');
      await store.updateProject(project.id, { modelId: 'model-a' });
      const state = await store.get(project.id);
      const sceneId = state.outline.chapters[0].scenes[0].id;
      await store.saveSceneText(project.id, sceneId, 'Wren reached the cliff.');
      const chatCompletions = jest.fn(async () => ({
        ok: true as const,
        value: {
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: 'Wren reached the cliff, breathless.' },
              finish_reason: 'stop',
            },
          ],
        },
      }));
      const snapshot = {
        instances: [{ id: 'inst-1', modelId: 'model-a', state: 'ready' }],
        models: [{ id: 'model-a', contextLength: 8192 }],
      } as unknown as LocalLlmSnapshot;
      const runs = new WritingRuns({
        store,
        service: {
          getSnapshot: () => snapshot,
          refreshInstances: async () => undefined,
          loadInstance: async () => ({ fault: null }),
          getSupervisor: () => ({ getHttpClient: () => ({ chatCompletions }) as never }),
        },
      });
      const job = await runs.start({ projectId: project.id, sceneId, kind: 'rewrite' });
      const finished = await waitFinished(runs, project.id, job.id);
      expect(finished.status).toBe('done');
      const call = (chatCompletions.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[] }])[0];
      expect(call.messages[1].content).toContain('Wren reached the cliff.');
      expect(call.messages[1].content).toContain('Rewrite the current scene text');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('起草场景并返回模型文本', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-runs-'));
    try {
      const store = new WritingStore(root);
      const project = await store.create('灯塔');
      await store.updateProject(project.id, { modelId: 'model-a' });
      const state = await store.get(project.id);
      const sceneId = state.outline.chapters[0].scenes[0].id;
      state.outline.chapters[0].scenes[0].beats = '主角来到灯塔';
      await store.saveOutline(project.id, state.outline);
      const chatCompletions = jest.fn(async () => ({
        ok: true as const,
        value: {
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: '夜色里，灯塔亮了。' },
              finish_reason: 'stop',
            },
          ],
        },
      }));
      const snapshot = {
        instances: [{ id: 'inst-1', modelId: 'model-a', state: 'ready' }],
        models: [{ id: 'model-a', contextLength: 8192 }],
      } as unknown as LocalLlmSnapshot;
      const runs = new WritingRuns({
        store,
        service: {
          getSnapshot: () => snapshot,
          refreshInstances: async () => undefined,
          loadInstance: async () => ({ fault: null }),
          getSupervisor: () => ({ getHttpClient: () => ({ chatCompletions }) as never }),
        },
      });
      const job = await runs.start({ projectId: project.id, sceneId, kind: 'draft' });
      const finished = await waitFinished(runs, project.id, job.id);
      expect(finished.status).toBe('done');
      expect(finished.text).toBe('夜色里，灯塔亮了。');
      expect(chatCompletions).toHaveBeenCalledTimes(1);
      const call = (chatCompletions.mock.calls[0] as unknown as [{ messages: { role: string; content: string }[]; max_tokens: number }])[0];
      expect(call.messages[0].role).toBe('system');
      expect(call.messages[1].content).toContain('Scene plan');
      expect(call.max_tokens).toBe(1024);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });

  it('场景循环：先计划后成稿，两次调用', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-runs-'));
    try {
      const store = new WritingStore(root);
      const project = await store.create('灯塔');
      await store.updateProject(project.id, { modelId: 'model-a' });
      const state = await store.get(project.id);
      const sceneId = state.outline.chapters[0].scenes[0].id;
      const replies = ['1. 入场\n2. 冲突\n3. 转折', '正文成稿。'];
      let call = 0;
      const chatCompletions = jest.fn(async () => {
        const content = replies[call] ?? '';
        call += 1;
        return {
          ok: true as const,
          value: { choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] },
        };
      });
      const snapshot = {
        instances: [{ id: 'inst-1', modelId: 'model-a', state: 'ready' }],
        models: [{ id: 'model-a', contextLength: 8192 }],
      } as unknown as LocalLlmSnapshot;
      const runs = new WritingRuns({
        store,
        service: {
          getSnapshot: () => snapshot,
          refreshInstances: async () => undefined,
          loadInstance: async () => ({ fault: null }),
          getSupervisor: () => ({ getHttpClient: () => ({ chatCompletions }) as never }),
        },
      });
      const job = await runs.start({ projectId: project.id, sceneId, kind: 'scene' });
      const finished = await waitFinished(runs, project.id, job.id);
      expect(finished.status).toBe('done');
      expect(chatCompletions).toHaveBeenCalledTimes(2);
      const first = (chatCompletions.mock.calls[0] as unknown as [{ messages: { content: string }[] }])[0];
      const second = (chatCompletions.mock.calls[1] as unknown as [{ messages: { content: string }[] }])[0];
      expect(first.messages[1].content).toContain('Do not write the prose yet');
      expect(second.messages[1].content).toContain('按以下计划写成正文');
      expect(second.messages[1].content).toContain('2. 冲突');
      expect(finished.text).toBe('正文成稿。');
      expect(finished.warnings[0]).toContain('场景计划');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
