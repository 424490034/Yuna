// info petDesktopStateCache 单测：push 版本号单调递增、长轮询有新 push 立即返回、超时返回旧快照
import {
  getPetDesktopStateSnapshot,
  pushPetDesktopInstances,
  resetPetDesktopStateCache,
  waitPetDesktopStateSince,
  type PetInstanceSnapshot,
} from '../petDesktopStateCache';

/** 构建一个实例快照（覆盖全部必填字段） */
function buildInstance(id: string, x: number): PetInstanceSnapshot {
  return {
    id,
    x,
    y: 0,
    facing: 'left',
    anim: 'idle-1',
    sleeping: false,
    bubble: null,
  };
}

beforeEach(() => {
  resetPetDesktopStateCache();
});

describe('petDesktopStateCache', () => {
  it('push 后 getSnapshot 返回最新实例列表且 counter 单调递增', () => {
    expect(getPetDesktopStateSnapshot().counter).toBe(0);
    pushPetDesktopInstances([buildInstance('a', 1)]);
    const first = getPetDesktopStateSnapshot();
    expect(first.counter).toBe(1);
    expect(first.instances).toHaveLength(1);
    expect(first.instances[0]?.id).toBe('a');
    pushPetDesktopInstances([buildInstance('a', 2), buildInstance('b', 3)]);
    const second = getPetDesktopStateSnapshot();
    expect(second.counter).toBe(2);
    expect(second.instances.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('waitSince 在挂起期间收到新 push 时立即 resolve 新快照', async () => {
    pushPetDesktopInstances([buildInstance('a', 1)]);
    const since = getPetDesktopStateSnapshot().counter;
    const startAt = Date.now();
    const pending = waitPetDesktopStateSince(since, 5000);
    pushPetDesktopInstances([buildInstance('a', 5)]);
    const result = await pending;
    /** 立即返回不应等到超时（留 4s 余量，防慢机器误判） */
    expect(Date.now() - startAt).toBeLessThan(4000);
    expect(result.counter).toBe(since + 1);
    expect(result.instances[0]?.x).toBe(5);
  });

  it('waitSince 无新 push 时挂起至 timeout 返回旧快照', async () => {
    pushPetDesktopInstances([buildInstance('a', 1)]);
    const snapshot = getPetDesktopStateSnapshot();
    const startAt = Date.now();
    const result = await waitPetDesktopStateSince(snapshot.counter, 120);
    /** 未被 push 唤醒，应等待到超时（至少 100ms） */
    expect(Date.now() - startAt).toBeGreaterThanOrEqual(100);
    expect(result.counter).toBe(snapshot.counter);
    expect(result.instances[0]?.id).toBe('a');
  });

  it('waitSince 传入的历史 counter 落后于当前版本时立即返回当前快照', async () => {
    pushPetDesktopInstances([buildInstance('a', 1)]);
    pushPetDesktopInstances([buildInstance('b', 2)]);
    const result = await waitPetDesktopStateSince(0, 5000);
    expect(result.counter).toBe(2);
    expect(result.instances.map((item) => item.id)).toEqual(['b']);
  });
});
