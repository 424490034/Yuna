/**
 * petApiState 叶子化状态缓存：叶子独立版本号、长轮询命中/超时/首拉基线。
 *
 * @jest-environment node
 */
import {
  getPetApiStateSnapshot,
  hasStateChanged,
  isInitialSince,
  pushPetApiPetLeaf,
  pushPetApiSection,
  resetPetApiState,
  waitPetApiStateSince,
  type PetApiSince,
} from '../petApiState';

beforeEach(() => {
  resetPetApiState();
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('petApiState 叶子版本', () => {
  it('初始全部叶版本为 0，实例叶表按需建档', () => {
    const state = getPetApiStateSnapshot();
    expect(state.sections.balance).toEqual({ counter: 0, data: null });
    expect(state.pets).toEqual({});
  });

  it('区块叶独立自增，不影响其他区块', () => {
    pushPetApiSection('balance', { percent: 42 });
    pushPetApiSection('balance', { percent: 55 });
    const state = getPetApiStateSnapshot();
    expect(state.sections.balance.counter).toBe(2);
    expect(state.sections.balance.data).toEqual({ percent: 55 });
    expect(state.sections.workStatus.counter).toBe(0);
  });

  it('实例叶独立自增，不同实例互不影响', () => {
    pushPetApiPetLeaf('main', 'say', { text: '你好' });
    pushPetApiPetLeaf('second', 'anim', { name: 'idle' });
    const state = getPetApiStateSnapshot();
    expect(state.pets.main.say.counter).toBe(1);
    expect(state.pets.main.anim.counter).toBe(0);
    expect(state.pets.second.anim.counter).toBe(1);
    expect(state.pets.second.say.counter).toBe(0);
  });

  it('空实例 id 写入被忽略', () => {
    pushPetApiPetLeaf('   ', 'say', { text: 'x' });
    expect(getPetApiStateSnapshot().pets).toEqual({});
  });

  it('快照为深拷贝，改动返回值不影响缓存', () => {
    pushPetApiSection('env', { city: '上海' });
    const snapshot = getPetApiStateSnapshot();
    snapshot.sections.env.data = { city: '被改掉' };
    expect(getPetApiStateSnapshot().sections.env.data).toEqual({ city: '上海' });
  });
});

describe('petApiState since 判定', () => {
  it('缺失 since 视为首拉，提供 since（哪怕全 0）则不是', () => {
    expect(isInitialSince(undefined)).toBe(true);
    const zero: PetApiSince = { sections: { balance: 0 }, pets: {} };
    expect(isInitialSince(zero)).toBe(false);
  });

  it('区块版本前进判定为已变化', () => {
    pushPetApiSection('notify', { text: 'x' });
    const state = getPetApiStateSnapshot();
    expect(hasStateChanged(state, { sections: { notify: 0 }, pets: {} })).toBe(true);
    expect(hasStateChanged(state, { sections: { notify: 1 }, pets: {} })).toBe(false);
  });

  it('实例叶版本前进判定为已变化', () => {
    pushPetApiPetLeaf('main', 'position', { x: 1, y: 2 });
    const state = getPetApiStateSnapshot();
    const stale: PetApiSince = { sections: {}, pets: { main: { position: 0 } } };
    const fresh: PetApiSince = { sections: {}, pets: { main: { position: 1 } } };
    expect(hasStateChanged(state, stale)).toBe(true);
    expect(hasStateChanged(state, fresh)).toBe(false);
  });
});

describe('petApiState 长轮询', () => {
  it('首拉立即返回 initial=true 与当前状态', async () => {
    const result = await waitPetApiStateSince(undefined, 5000);
    expect(result.initial).toBe(true);
    expect(result.state.sections.balance.counter).toBe(0);
  });

  it('since 之后已有变化立即返回', async () => {
    pushPetApiSection('config', { font: 13 });
    const result = await waitPetApiStateSince({ sections: { config: 0 }, pets: {} }, 5000);
    expect(result.initial).toBe(false);
    expect(result.state.sections.config.counter).toBe(1);
  });

  it('无变化时挂起到写入后立即唤醒', async () => {
    const pending = waitPetApiStateSince({ sections: { menu: 0 }, pets: {} }, 5000);
    /** 未完成标记 */
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    pushPetApiSection('menu', { items: [] });
    const result = await pending;
    expect(result.state.sections.menu.counter).toBe(1);
  });

  it('无变化且超时后返回当前状态', async () => {
    const pending = waitPetApiStateSince({ sections: { env: 0 }, pets: {} }, 1000);
    jest.advanceTimersByTime(1000);
    const result = await pending;
    expect(result.initial).toBe(false);
    expect(result.state.sections.env.counter).toBe(0);
  });
});
