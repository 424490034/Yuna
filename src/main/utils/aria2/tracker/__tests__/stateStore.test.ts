import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDefaultTrackerState } from '../constants';
import { TrackerStateStore } from '../stateStore';

describe('TrackerStateStore', () => {
  let dir = '';

  beforeEach(async () => {
    dir = await fs.mkdtemp(join(tmpdir(), 'tracker-store-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('持久化并重新加载状态', async () => {
    const filePath = join(dir, 'tracker-state.json');
    const store = new TrackerStateStore(filePath);
    const state = createDefaultTrackerState();
    state.revision = 7;
    state.effective = ['http://h.example/announce'];
    state.lastAttemptAt = 123;
    state.nextCheckAt = 456;
    state.pendingEngineApply = true;

    await store.save(state);
    const loaded = await new TrackerStateStore(filePath).load();

    expect(loaded).toMatchObject({
      revision: 7,
      effective: ['http://h.example/announce'],
      lastAttemptAt: 123,
      nextCheckAt: 456,
      pendingEngineApply: true,
    });
  });

  it('状态文件损坏时回退默认值', async () => {
    const filePath = join(dir, 'tracker-state.json');
    await fs.writeFile(filePath, '{not-json', 'utf-8');
    const loaded = await new TrackerStateStore(filePath).load();
    expect(loaded.revision).toBe(0);
    expect(loaded.effective).toEqual([]);
  });
});
