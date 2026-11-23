import {
  SeedTargetError,
  applySeedTargetToTask,
  buildSeedTargetOptions,
  evaluateSeedTarget,
  normalizeSeedOptionValues,
  normalizeSeedTargetPatch,
  parseSeedTargetOptions,
  resolveSeedTargetAction,
} from '../index';
import type { SeedTargetTaskPort } from '../index';

/**
 * 创建任务端口假实现
 * @param status 任务状态
 * @param isBt 是否 BT 任务
 * @returns 端口与调用记录
 */
const createPort = (status: string, isBt = true) => {
  const calls: string[] = [];
  const port: SeedTargetTaskPort = {
    getStatus: jest.fn(async () => ({ status, isBt })),
    changeOptions: jest.fn(async () => {
      calls.push('change');
    }),
    pause: jest.fn(async () => {
      calls.push('pause');
    }),
    resume: jest.fn(async () => {
      calls.push('resume');
    }),
  };
  return { port, calls };
};

describe('seed target normalization', () => {
  it('映射做种目标为 aria2 选项', () => {
    expect(
      buildSeedTargetOptions({ seedRatio: 2.5, seedTime: 60 }),
    ).toEqual({
      'seed-ratio': '2.5',
      'seed-time': '60',
    });
  });

  it('解析 aria2 选项并保留默认值', () => {
    expect(parseSeedTargetOptions({ 'seed-ratio': '3', 'seed-time': '30' })).toEqual({
      seedRatio: 3,
      seedTime: 30,
    });
    expect(parseSeedTargetOptions({ 'seed-ratio': 'bad' })).toEqual({
      seedRatio: 1,
      seedTime: 0,
    });
  });

  it('接受空值表示不限制', () => {
    expect(normalizeSeedTargetPatch({ seedRatio: null, seedTime: null })).toEqual({
      seedRatio: 0,
      seedTime: 0,
    });
  });

  it.each([
    [{ seedRatio: -1 }],
    [{ seedRatio: 101 }],
    [{ seedTime: -1 }],
    [{ seedTime: 1.5 }],
    [{ seedTime: 525601 }],
    [{ seedRatio: Number.NaN }],
    [{ seedRatio: '2' }],
    [{}],
  ])('拒绝非法做种目标 %j', (patch) => {
    expect(() => normalizeSeedTargetPatch(patch)).toThrow(SeedTargetError);
  });

  it('校验新增任务选项中的做种目标', () => {
    expect(
      normalizeSeedOptionValues({ 'seed-ratio': '2', 'seed-time': '15' }),
    ).toEqual({
      'seed-ratio': '2',
      'seed-time': '15',
    });
    expect(() => normalizeSeedOptionValues({ 'seed-ratio': '-2' })).toThrow(
      SeedTargetError,
    );
  });
});

describe('seed target evaluation', () => {
  it('分享率达到目标时判定达到', () => {
    const result = evaluateSeedTarget(
      { completedBytes: 1000, uploadedBytes: 1000, seededSeconds: 0 },
      { seedRatio: 1, seedTime: 0 },
    );
    expect(result).toMatchObject({
      ratio: 1,
      ratioReached: true,
      timeReached: false,
      reached: true,
      reason: 'ratio',
    });
  });

  it('做种时长达到目标时判定达到', () => {
    const result = evaluateSeedTarget(
      { completedBytes: 1000, uploadedBytes: 100, seededSeconds: 3600 },
      { seedRatio: 0, seedTime: 60 },
    );
    expect(result).toMatchObject({
      ratioReached: false,
      timeReached: true,
      reached: true,
      reason: 'time',
    });
  });

  it('目标为 0 表示不限制', () => {
    const result = evaluateSeedTarget(
      { completedBytes: 1000, uploadedBytes: 5000, seededSeconds: 7200 },
      { seedRatio: 0, seedTime: 0 },
    );
    expect(result.reached).toBe(false);
    expect(result.reason).toBeNull();
  });

  it('未达到目标时不停止', () => {
    const result = evaluateSeedTarget(
      { completedBytes: 1000, uploadedBytes: 500, seededSeconds: 30 },
      { seedRatio: 1, seedTime: 60 },
    );
    expect(result.reached).toBe(false);
  });
});

describe('seed target action', () => {
  it('活动做种任务达到目标时停止', () => {
    expect(
      resolveSeedTargetAction({
        reached: true,
        status: 'active',
        isSeeding: true,
      }),
    ).toBe('stop');
  });

  it('非活动任务达到目标时不重复停止', () => {
    expect(
      resolveSeedTargetAction({
        reached: true,
        status: 'paused',
        isSeeding: false,
      }),
    ).toBe('none');
  });

  it('未达到目标或非做种任务不停止', () => {
    expect(
      resolveSeedTargetAction({
        reached: false,
        status: 'active',
        isSeeding: true,
      }),
    ).toBe('none');
    expect(
      resolveSeedTargetAction({
        reached: true,
        status: 'active',
        isSeeding: false,
      }),
    ).toBe('none');
  });
});

describe('applySeedTargetToTask', () => {
  it('活动任务先暂停再修改并恢复', async () => {
    const { port, calls } = createPort('active');
    const result = await applySeedTargetToTask(port, {
      gid: 'gid-1',
      patch: { seedRatio: 2, seedTime: 30 },
    });
    expect(result).toMatchObject({
      gid: 'gid-1',
      success: true,
      paused: true,
    });
    expect(calls).toEqual(['pause', 'change', 'resume']);
  });

  it('暂停任务直接修改目标', async () => {
    const { port, calls } = createPort('paused');
    const result = await applySeedTargetToTask(port, {
      gid: 'gid-2',
      patch: { seedRatio: 1 },
    });
    expect(result.paused).toBe(false);
    expect(calls).toEqual(['change']);
  });

  it('非 BT 任务拒绝修改', async () => {
    const { port } = createPort('active', false);
    await expect(
      applySeedTargetToTask(port, { gid: 'gid-3', patch: { seedRatio: 1 } }),
    ).rejects.toBeInstanceOf(SeedTargetError);
  });

  it('完成或错误任务拒绝修改', async () => {
    const { port } = createPort('complete');
    await expect(
      applySeedTargetToTask(port, { gid: 'gid-4', patch: { seedTime: 10 } }),
    ).rejects.toBeInstanceOf(SeedTargetError);
  });

  it('修改失败后仍恢复任务', async () => {
    const { port, calls } = createPort('active');
    (port.changeOptions as jest.Mock).mockRejectedValueOnce(
      new Error('change failed'),
    );
    await expect(
      applySeedTargetToTask(port, { gid: 'gid-5', patch: { seedRatio: 1 } }),
    ).rejects.toThrow('change failed');
    expect(calls).toEqual(['pause', 'resume']);
  });
});
