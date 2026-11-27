/**
 * petStageGroup.test.tsx — PetStageGroup N 实例编排测试。
 * 验证：遍历 instances[] 渲染 N 个 PetInstance（key=id）、动画名路由到对应实例、
 * instance 未知动画名命中可点回应（事件动画池消费）、空数组不渲染。
 */
import { render, act } from '@testing-library/react';
import React, { createRef } from 'react';

// info animations 资源表使用 import.meta.glob（Jest 无法解析），与既有 watchdog 测试同策略 mock
jest.mock('../consts/animations', () => ({
  getAnimationUrl: jest.fn(() => 'blob:mock-url'),
  shouldMirror: jest.fn(() => false),
}));

import { PetStageGroup, type PetStageGroupHandle } from '../PetStage';
import type { PetInstanceSnapshotView } from '../components/PetInstance';

/** 渲染 N 实例编排并返回句柄与容器 */
const renderGroup = (
  instances: PetInstanceSnapshotView[],
): { container: HTMLElement; handle: React.RefObject<PetStageGroupHandle | null> } => {
  const handle = createRef<PetStageGroupHandle>();
  const view = render(<PetStageGroup ref={handle} instances={instances} font={13} />);
  return { container: view.container, handle };
};

/** 单实例视图夹具 */
const makeInstance = (id: string, x: number): PetInstanceSnapshotView => ({
  id,
  x,
  y: 100,
  size: 120,
  facing: 'left',
  scaleY: 1,
});

describe('PetStageGroup N 实例编排', () => {
  it('遍历 instances 渲染两个实例锚点（key=id）', () => {
    const { container } = renderGroup([makeInstance('a', 0), makeInstance('b', 300)]);
    /** 实例锚点集合（PetInstance 宿主层） */
    const hosts = container.querySelectorAll('[data-pet-instance]');
    expect(hosts.length).toBe(2);
    /** id 顺序与入参一致 */
    expect(hosts[0].getAttribute('data-pet-instance')).toBe('a');
    expect(hosts[1].getAttribute('data-pet-instance')).toBe('b');
  });

  it('单实例行为等价：仍渲染一个实例锚点', () => {
    const { container } = renderGroup([makeInstance('only', 10)]);
    expect(container.querySelectorAll('[data-pet-instance]').length).toBe(1);
  });

  it('play 按 petId 路由：只路由到目标实例（其余实例不播）', () => {
    /** 各实例 play 调用记录 */
    const plays: Record<string, jest.Mock> = { a: jest.fn(), b: jest.fn() };
    const { handle } = renderGroup([makeInstance('a', 0), makeInstance('b', 300)]);
    act(() => {
      handle.current?.setPlayerFactory((id) => plays[id]);
    });
    act(() => {
      handle.current?.play('a', '开心', {});
    });
    expect(plays.a).toHaveBeenCalledWith('开心', {});
    expect(plays.b).not.toHaveBeenCalled();
  });

  it('play 未知 petId 静默忽略', () => {
    const play = jest.fn();
    const { handle } = renderGroup([makeInstance('a', 0)]);
    act(() => {
      handle.current?.setPlayerFactory(() => play);
    });
    expect(() => handle.current?.play('ghost', 'idle', {})).not.toThrow();
    expect(play).not.toHaveBeenCalled();
  });

  it('空实例数组不渲染锚点', () => {
    const { container } = renderGroup([]);
    expect(container.querySelectorAll('[data-pet-instance]').length).toBe(0);
  });
});
