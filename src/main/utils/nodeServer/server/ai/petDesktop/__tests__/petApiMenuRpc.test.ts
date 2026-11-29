/**
 * petApiMenuRpc — 第三方菜单通道单测。
 *
 * 覆盖：item 注册/清除/缺 owner、events 读取即消费与 wait 长轮询上限夹取、未知 op。
 *
 * @jest-environment node
 */
import {
  drainPetApiMenuEvents,
  getPetApiMenuItems,
  pushPetApiMenuClick,
  resetPetApiMenu,
} from '../../../../../petDesktop/petApiMenu';
import petApiMenuRpc from '../petApiMenuRpc';

/** 构造 handler 入参 */
const makeRequest = (body: Record<string, unknown>) =>
  ({
    source: 'test',
    requestBody: { body },
    responseBody: { body: {} },
  }) as unknown as Parameters<typeof petApiMenuRpc>[0];

beforeEach(() => {
  resetPetApiMenu();
});

describe('menu item 注册', () => {
  it('注册某 owner 菜单项', async () => {
    const result = await petApiMenuRpc(
      makeRequest({ op: 'item', owner: 'plugin-a', labels: ['甲', '乙'] }),
    );
    expect(result).toEqual({ ok: true });
    expect(getPetApiMenuItems()).toEqual([
      { owner: 'plugin-a', label: '甲' },
      { owner: 'plugin-a', label: '乙' },
    ]);
  });

  it('remove 为真时清除该 owner', async () => {
    await petApiMenuRpc(makeRequest({ op: 'item', owner: 'plugin-a', labels: ['甲'] }));
    const result = await petApiMenuRpc(makeRequest({ op: 'item', owner: 'plugin-a', remove: true }));
    expect(result).toEqual({ ok: true });
    expect(getPetApiMenuItems()).toEqual([]);
  });

  it('缺 owner 返回 invalid-owner', async () => {
    const result = await petApiMenuRpc(makeRequest({ op: 'item', labels: ['甲'] }));
    expect(result).toEqual({ ok: false, error: 'invalid-owner' });
  });

  it('labels 非数组时按空清单清除', async () => {
    await petApiMenuRpc(makeRequest({ op: 'item', owner: 'plugin-a', labels: ['甲'] }));
    await petApiMenuRpc(makeRequest({ op: 'item', owner: 'plugin-a', labels: 'x' }));
    expect(getPetApiMenuItems()).toEqual([]);
  });
});

describe('menu events 读取', () => {
  it('非 wait 时直接取当前队列（读取即消费）', async () => {
    pushPetApiMenuClick({ owner: 'plugin-a', label: '甲', petId: 'main' });
    const result = await petApiMenuRpc(makeRequest({ op: 'events', owner: 'plugin-a' }));
    expect(result.ok).toBe(true);
    expect(result.events).toHaveLength(1);
    expect(drainPetApiMenuEvents('plugin-a')).toEqual([]);
  });

  it('缺 owner 返回 invalid-owner', async () => {
    const result = await petApiMenuRpc(makeRequest({ op: 'events' }));
    expect(result).toEqual({ ok: false, error: 'invalid-owner' });
  });

  it('wait 为真时挂起并在入队后返回', async () => {
    const pending = petApiMenuRpc(
      makeRequest({ op: 'events', owner: 'plugin-a', wait: true, timeoutMs: 1_000 }),
    );
    pushPetApiMenuClick({ owner: 'plugin-a', label: '乙', petId: 'main' });
    const result = await pending;
    expect(result.events?.map((event) => event.label)).toEqual(['乙']);
  });

  it('wait 超时返回空数组', async () => {
    const result = await petApiMenuRpc(
      makeRequest({ op: 'events', owner: 'plugin-a', wait: true, timeoutMs: 10 }),
    );
    expect(result).toEqual({ ok: true, events: [] });
  });
});

describe('未知 op', () => {
  it('返回 invalid-op', async () => {
    const result = await petApiMenuRpc(makeRequest({ op: 'unknown', owner: 'a' }));
    expect(result).toEqual({ ok: false, error: 'invalid-op' });
  });
});
