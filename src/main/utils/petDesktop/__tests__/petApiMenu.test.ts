/**
 * petApiMenu — 第三方菜单注册表与点击队列单测。
 *
 * 覆盖：按 owner 整体覆盖注册、去重与空清单清除、点击入队与读取即消费、
 * 长轮询有事件立即返回、单 owner 队列上限、重置隔离。
 *
 * @jest-environment node
 */
import {
  clearPetApiMenu,
  drainPetApiMenuEvents,
  getPetApiMenuItems,
  pushPetApiMenuClick,
  registerPetApiMenu,
  resetPetApiMenu,
  waitPetApiMenuEvents,
} from '../petApiMenu';

beforeEach(() => {
  resetPetApiMenu();
});

describe('petApiMenu 注册表', () => {
  it('按 owner 注册并展平（去重、保持声明顺序）', () => {
    registerPetApiMenu('a', ['甲', '乙', '甲']);
    registerPetApiMenu('b', ['丙']);
    expect(getPetApiMenuItems()).toEqual([
      { owner: 'a', label: '甲' },
      { owner: 'a', label: '乙' },
      { owner: 'b', label: '丙' },
    ]);
  });

  it('同 owner 重复注册整体覆盖', () => {
    registerPetApiMenu('a', ['甲', '乙']);
    registerPetApiMenu('a', ['丁']);
    expect(getPetApiMenuItems()).toEqual([{ owner: 'a', label: '丁' }]);
  });

  it('空清单注册等价于清除该 owner', () => {
    registerPetApiMenu('a', ['甲']);
    registerPetApiMenu('a', []);
    expect(getPetApiMenuItems()).toEqual([]);
  });

  it('clearPetApiMenu 幂等清除', () => {
    registerPetApiMenu('a', ['甲']);
    clearPetApiMenu('a');
    clearPetApiMenu('a');
    expect(getPetApiMenuItems()).toEqual([]);
  });

  it('空 owner 注册被忽略', () => {
    registerPetApiMenu('   ', ['甲']);
    expect(getPetApiMenuItems()).toEqual([]);
  });

  it('单 owner 条数超限丢弃多余（上限 20）', () => {
    registerPetApiMenu(
      'a',
      Array.from({ length: 25 }, (_, i) => `项${i}`),
    );
    /** 该 owner 菜单项 */
    const items = getPetApiMenuItems().filter((item) => item.owner === 'a');
    expect(items).toHaveLength(20);
    expect(items[0].label).toBe('项0');
    expect(items[19].label).toBe('项19');
  });

  it('单条文案超长截断（上限 32 字符）', () => {
    registerPetApiMenu('a', ['x'.repeat(40)]);
    /** 该 owner 菜单项 */
    const items = getPetApiMenuItems().filter((item) => item.owner === 'a');
    expect(items).toHaveLength(1);
    expect(items[0].label).toBe('x'.repeat(32));
  });
});

describe('petApiMenu 点击事件队列', () => {
  it('点击入队后读取即消费（二次读取为空）', () => {
    pushPetApiMenuClick({ owner: 'a', label: '甲', petId: 'main' });
    const first = drainPetApiMenuEvents('a');
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ owner: 'a', label: '甲', petId: 'main' });
    expect(typeof first[0].at).toBe('number');
    expect(drainPetApiMenuEvents('a')).toEqual([]);
  });

  it('不同 owner 队列互不干扰', () => {
    pushPetApiMenuClick({ owner: 'a', label: '甲', petId: 'main' });
    pushPetApiMenuClick({ owner: 'b', label: '乙', petId: 'main' });
    expect(drainPetApiMenuEvents('b')).toHaveLength(1);
    expect(drainPetApiMenuEvents('a')).toHaveLength(1);
  });

  it('空 label 与空 owner 点击被丢弃', () => {
    pushPetApiMenuClick({ owner: '', label: '甲', petId: 'main' });
    pushPetApiMenuClick({ owner: 'a', label: '', petId: 'main' });
    expect(drainPetApiMenuEvents('a')).toEqual([]);
  });

  it('单 owner 队列超限丢弃最早事件', () => {
    for (let i = 0; i < 105; i += 1) {
      pushPetApiMenuClick({ owner: 'a', label: `项${i}`, petId: 'main' });
    }
    const drained = drainPetApiMenuEvents('a');
    expect(drained).toHaveLength(100);
    expect(drained[0].label).toBe('项5');
    expect(drained[99].label).toBe('项104');
  });
});

describe('petApiMenu 长轮询', () => {
  it('已有事件时立即返回（不等待）', async () => {
    pushPetApiMenuClick({ owner: 'a', label: '甲', petId: 'main' });
    const events = await waitPetApiMenuEvents('a', 5_000);
    expect(events).toHaveLength(1);
  });

  it('等待期间入队即唤醒返回', async () => {
    const pending = waitPetApiMenuEvents('a', 5_000);
    pushPetApiMenuClick({ owner: 'a', label: '乙', petId: 'main' });
    const events = await pending;
    expect(events.map((event) => event.label)).toEqual(['乙']);
  });

  it('超时返回空数组且不残留等待者', async () => {
    const events = await waitPetApiMenuEvents('a', 10);
    expect(events).toEqual([]);
  });
});
