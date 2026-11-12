/**
 * TaskCreate 广告冻结单测。
 *
 * 覆盖：同表面跨轮稳定、表面重建后按新快照重建、能力关闭不广告、
 * 设置关闭后新表面移除陈旧广告、运行时校验仍按实时能力拒绝。
 */

import { judgeTaskIsolationRequest } from '../../worktree/taskIsolationCore';
import { clearIdeToolDefCaches, getThreadIdeToolDefCache } from '../ideToolDefCache';
import {
  judgeSubagentModelRequest,
  resolveTaskCreateAdvert,
  type TaskCreateAdvertSnapshot,
} from '../taskCreateModelCore';

/** 按线程与指纹建立表面并解析冻结广告（与装配路径同构） */
function resolveSurfaceAdvert(params: {
  threadId: string;
  fingerprint: string;
  live: TaskCreateAdvertSnapshot;
}) {
  return resolveTaskCreateAdvert(
    getThreadIdeToolDefCache(params.threadId, params.fingerprint).getSurfaceSnapshot(() => params.live),
  );
}

describe('resolveTaskCreateAdvert', () => {
  beforeEach(() => {
    clearIdeToolDefCaches();
  });

  it('能力开启时广告按调用模型与按任务隔离', () => {
    expect(
      resolveTaskCreateAdvert({ perCallModelEnabled: true, isolationEnabled: true }),
    ).toEqual({ advertiseModel: true, advertiseIsolated: true });
  });

  it('能力关闭时均不广告', () => {
    expect(
      resolveTaskCreateAdvert({ perCallModelEnabled: false, isolationEnabled: false }),
    ).toEqual({ advertiseModel: false, advertiseIsolated: false });
  });

  it('两种能力互不影响', () => {
    expect(
      resolveTaskCreateAdvert({ perCallModelEnabled: true, isolationEnabled: false }),
    ).toEqual({ advertiseModel: true, advertiseIsolated: false });
    expect(
      resolveTaskCreateAdvert({ perCallModelEnabled: false, isolationEnabled: true }),
    ).toEqual({ advertiseModel: false, advertiseIsolated: true });
  });
});

describe('TaskCreate 广告冻结边界', () => {
  beforeEach(() => {
    clearIdeToolDefCaches();
  });

  it('同一表面跨轮稳定：设置变化不中途改写已冻结广告', () => {
    const first = resolveSurfaceAdvert({
      threadId: 't-stable',
      fingerprint: 'fp-a',
      live: { perCallModelEnabled: true, isolationEnabled: true },
    });
    const later = resolveSurfaceAdvert({
      threadId: 't-stable',
      fingerprint: 'fp-a',
      live: { perCallModelEnabled: false, isolationEnabled: false },
    });
    expect(later).toEqual(first);
    expect(later).toEqual({ advertiseModel: true, advertiseIsolated: true });
  });

  it('表面重建后按新快照重建广告', () => {
    const first = resolveSurfaceAdvert({
      threadId: 't-rebuild',
      fingerprint: 'fp-a',
      live: { perCallModelEnabled: true, isolationEnabled: false },
    });
    const rebuilt = resolveSurfaceAdvert({
      threadId: 't-rebuild',
      fingerprint: 'fp-b',
      live: { perCallModelEnabled: false, isolationEnabled: true },
    });
    expect(first).toEqual({ advertiseModel: true, advertiseIsolated: false });
    expect(rebuilt).toEqual({ advertiseModel: false, advertiseIsolated: true });
  });

  it('能力关闭时建立表面：不广告 model/isolated', () => {
    const advert = resolveSurfaceAdvert({
      threadId: 't-off',
      fingerprint: 'fp-a',
      live: { perCallModelEnabled: false, isolationEnabled: false },
    });
    expect(advert).toEqual({ advertiseModel: false, advertiseIsolated: false });
  });

  it('设置关闭后新表面移除陈旧广告', () => {
    const oldSurface = resolveSurfaceAdvert({
      threadId: 't-close',
      fingerprint: 'fp-old',
      live: { perCallModelEnabled: true, isolationEnabled: true },
    });
    expect(oldSurface).toEqual({ advertiseModel: true, advertiseIsolated: true });
    const newSurface = resolveSurfaceAdvert({
      threadId: 't-close',
      fingerprint: 'fp-new',
      live: { perCallModelEnabled: false, isolationEnabled: false },
    });
    expect(newSurface).toEqual({ advertiseModel: false, advertiseIsolated: false });
  });

  it('清理工具定义缓存后表面快照同样重建', () => {
    const first = resolveSurfaceAdvert({
      threadId: 't-clear',
      fingerprint: 'fp-a',
      live: { perCallModelEnabled: true, isolationEnabled: true },
    });
    expect(first).toEqual({ advertiseModel: true, advertiseIsolated: true });
    clearIdeToolDefCaches();
    const rebuilt = resolveSurfaceAdvert({
      threadId: 't-clear',
      fingerprint: 'fp-a',
      live: { perCallModelEnabled: false, isolationEnabled: false },
    });
    expect(rebuilt).toEqual({ advertiseModel: false, advertiseIsolated: false });
  });

  it('运行时校验不受广告快照影响：实时能力关闭仍拒绝', () => {
    const advert = resolveSurfaceAdvert({
      threadId: 't-runtime',
      fingerprint: 'fp-a',
      live: { perCallModelEnabled: true, isolationEnabled: true },
    });
    expect(advert).toEqual({ advertiseModel: true, advertiseIsolated: true });
    // info 表面广告仍开启，但实时能力已关闭：擅自传入仍按现有规则拒绝
    expect(judgeSubagentModelRequest({ value: 'm-1', capabilityEnabled: false }).ok).toBe(false);
    expect(judgeTaskIsolationRequest({ value: true, capabilityEnabled: false }).ok).toBe(false);
  });
});
