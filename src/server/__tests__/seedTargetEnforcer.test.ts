/**
 * @jest-environment node
 */
import { createSeedTargetEnforcer } from '../core/seedTargetEnforcer';
import { createFakeRpc } from './helpers/fakeRpc';

describe('seed target enforcer', () => {
  it('分享率达到目标时停止活动做种任务', async () => {
    const fake = createFakeRpc({
      active: [
        {
          gid: '1111111111111111',
          status: 'active',
          seeder: 'true',
          completedLength: '1000',
          uploadLength: '1200',
          bittorrent: { info: { name: 'demo' } },
        },
      ],
      options: {
        '1111111111111111': { 'seed-ratio': '1', 'seed-time': '0' },
      },
    });
    const enforcer = createSeedTargetEnforcer({
      rpc: fake.rpc,
      getDefaultTarget: () => ({ seedRatio: 1, seedTime: 0 }),
    });

    const events = await enforcer.sweep();

    expect(events).toEqual([
      {
        gid: '1111111111111111',
        reason: 'ratio',
        ratio: 1.2,
        seededSeconds: 0,
      },
    ]);
    expect(fake.forcePause).toHaveBeenCalledWith('1111111111111111');
  });

  it('选项读取失败时跳过任务，不按全局目标误停', async () => {
    const fake = createFakeRpc({
      active: [
        {
          gid: '2222222222222222',
          status: 'active',
          seeder: 'true',
          completedLength: '1000',
          uploadLength: '5000',
          infoHash: 'abcdef',
        },
      ],
    });
    jest
      .mocked(fake.rpc.getOption)
      .mockRejectedValueOnce(new Error('rpc down'));
    const enforcer = createSeedTargetEnforcer({
      rpc: fake.rpc,
      getDefaultTarget: () => ({ seedRatio: 1, seedTime: 0 }),
    });

    expect(await enforcer.sweep()).toEqual([]);
    expect(fake.forcePause).not.toHaveBeenCalled();
  });

  it('时长目标由 aria2 负责，扫描不按内存计时停止', async () => {
    const fake = createFakeRpc({
      active: [
        {
          gid: '3333333333333333',
          status: 'active',
          seeder: 'true',
          completedLength: '1000',
          uploadLength: '100',
          infoHash: 'abcdef',
        },
      ],
      options: {
        '3333333333333333': { 'seed-ratio': '0', 'seed-time': '60' },
      },
    });
    const enforcer = createSeedTargetEnforcer({
      rpc: fake.rpc,
      getDefaultTarget: () => ({ seedRatio: 0, seedTime: 60 }),
    });

    expect(await enforcer.sweep()).toEqual([]);
    expect(fake.forcePause).not.toHaveBeenCalled();
  });

  it('未达到目标或非做种任务不停止', async () => {
    const fake = createFakeRpc({
      active: [
        {
          gid: '4444444444444444',
          status: 'active',
          seeder: 'true',
          completedLength: '1000',
          uploadLength: '500',
          bittorrent: { info: { name: 'demo' } },
        },
        {
          gid: '5555555555555555',
          status: 'active',
          seeder: 'false',
          completedLength: '1000',
          uploadLength: '5000',
          bittorrent: { info: { name: 'demo2' } },
        },
      ],
      options: {
        '4444444444444444': { 'seed-ratio': '1', 'seed-time': '0' },
        '5555555555555555': { 'seed-ratio': '1', 'seed-time': '0' },
      },
    });
    const enforcer = createSeedTargetEnforcer({
      rpc: fake.rpc,
      getDefaultTarget: () => ({ seedRatio: 1, seedTime: 0 }),
    });

    expect(await enforcer.sweep()).toEqual([]);
    expect(fake.forcePause).not.toHaveBeenCalled();
  });
});
