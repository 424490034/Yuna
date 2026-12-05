/**
 * petDriverInstanceSync.test.ts — 多实例注册表同步测试。
 * 验证：wanted 多实例时逐只创建保留既有、id 消失注销、size 原位更新、
 * 单实例入参向后兼容（instance 形态不变）。
 */
import {
  createDriverInstance,
  syncInstancesToMulti,
  type DriverInstance,
} from '../petDriverInstance';

/** 构造实例便捷（id 列表批量建） */
const makeList = (ids: string[], center: { x: number; y: number }): DriverInstance[] =>
  ids.map((id) => createDriverInstance(id, 100, center));

describe('syncInstancesToMulti 多实例注册', () => {
  const center = { x: 200, y: 200 };

  it('wanted null 清空全部实例（orb 形态禁用驱动器）', () => {
    const list = makeList(['a', 'b'], center);
    syncInstancesToMulti(list, null, center);
    expect(list).toHaveLength(0);
  });

  it('空 wanted 数组清空全部', () => {
    const list = makeList(['a'], center);
    syncInstancesToMulti(list, [], center);
    expect(list).toHaveLength(0);
  });

  it('新增实例追加、既有实例保留（不重置位置）', () => {
    const list = makeList(['a'], center);
    const before = list[0].body.x;
    syncInstancesToMulti(
      list,
      [
        { id: 'a', size: 100 },
        { id: 'b', size: 120 },
      ],
      center,
    );
    expect(list.map((inst) => inst.id)).toEqual(['a', 'b']);
    expect(list[0].body.x).toBe(before);
    expect(list[1].body.size).toBe(120);
  });

  it('消失实例被注销且顺序保持', () => {
    const list = makeList(['a', 'b', 'c'], center);
    syncInstancesToMulti(list, [{ id: 'a', size: 100 }, { id: 'c', size: 100 }], center);
    expect(list.map((inst) => inst.id)).toEqual(['a', 'c']);
  });

  it('size 变化原位更新不重建（位置不变）', () => {
    const list = makeList(['a'], center);
    syncInstancesToMulti(list, [{ id: 'a', size: 260 }], center);
    expect(list[0].body.x).toBe(center.x);
    expect(list[0].body.size).toBe(260);
  });

  it('全换 id 时从初始中心重建（等价旧单实例语义）', () => {
    const list = makeList(['a'], center);
    const nextCenter = { x: 300, y: 300 };
    syncInstancesToMulti(list, [{ id: 'b', size: 100 }], nextCenter);
    expect(list.map((inst) => inst.id)).toEqual(['b']);
    expect(list[0].body.x).toBe(nextCenter.x);
  });
});

describe('syncInstancesToMulti 固定位置切换', () => {
  it('从固定切回自由时解除 resting，允许重力重新接管', () => {
    const center = { x: 200, y: 200 };
    const list = makeList(['a'], center);
    syncInstancesToMulti(list, [{ id: 'a', size: 100, fixed: true }], center);
    list[0].body.resting = true;
    syncInstancesToMulti(list, [{ id: 'a', size: 100, fixed: false }], center);
    expect(list[0].fixed).toBe(false);
    expect(list[0].body.resting).toBe(false);
  });
});
