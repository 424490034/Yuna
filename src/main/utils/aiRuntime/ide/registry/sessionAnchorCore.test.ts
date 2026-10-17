import { resolveThreadArtifactsDir, toReadonlySnapshot } from './sessionAnchorCore';

describe('resolveThreadArtifactsDir', () => {
  it('返回按线程稳定的工件目录锚点', () => {
    const first = resolveThreadArtifactsDir('thread-1');
    const second = resolveThreadArtifactsDir('thread-1');
    expect(first).toBe(second);
    expect(first).toContain('thread-1');
    // info 不同线程目录不同
    expect(resolveThreadArtifactsDir('thread-2')).not.toBe(first);
  });
});

describe('toReadonlySnapshot', () => {
  it('返回冻结浅拷贝（顶层不可写）', () => {
    const snapshot = { currentId: 'a', threads: [{ id: 'a' }] };
    const readonly = toReadonlySnapshot(snapshot);
    expect(Object.isFrozen(readonly)).toBe(true);
    expect(readonly.currentId).toBe('a');
    expect(() => {
      (readonly as { currentId: string }).currentId = 'b';
    }).toThrow();
    // info 原对象未被冻结，仍可写（权威缓存不受影响）
    expect(Object.isFrozen(snapshot)).toBe(false);
    snapshot.currentId = 'b';
    expect(snapshot.currentId).toBe('b');
  });
});
