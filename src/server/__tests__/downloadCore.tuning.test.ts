/**
 * @jest-environment node
 */
import { Aria2DownloadCore } from '../core/downloadCore';
import {
  DEFAULT_TUNING_SETTINGS,
  type TuningSettings,
} from '../core/tuning';
import {
  createDefaultSettings,
  type ServerSettings,
  type SettingsPersistence,
} from '../core/settings';
import { createFakeRpc } from './helpers/fakeRpc';

/**
 * 创建内存设置存储
 * @param initial 初始设置
 * @returns 存储与写入记录
 */
const createMemoryStore = (
  initial: ServerSettings = createDefaultSettings(),
) => {
  let current = initial;
  const read = jest.fn(async () => current);
  const write = jest.fn(async (next: ServerSettings) => {
    current = next;
  });
  const store: SettingsPersistence = { read, write };
  return { store, write, current: () => current };
};

/**
 * 创建测试核心
 * @param init 初始化选项
 * @returns 核心与 RPC 假实现
 */
const createCore = (init: {
  settingsStore?: SettingsPersistence;
  getSpeedLimitEffective?: () => { download: number; upload: number };
  onSettingsChange?: (settings: ServerSettings) => void;
} = {}) => {
  const fake = createFakeRpc();
  const core = new Aria2DownloadCore({
    rpc: fake.rpc,
    policy: { defaultDir: '/downloads', allowedDirs: ['/downloads'] },
    allowedSchemes: ['http', 'https', 'magnet'],
    maxTasksPerAdd: 5,
    ...init,
  });
  return { core, fake };
};

/** 调优补丁 */
const tuningPatch: TuningSettings = {
  ...DEFAULT_TUNING_SETTINGS,
  maxConcurrentDownloads: 9,
  split: 3,
  maxOverallDownloadLimit: 4096,
};

describe('download core tuning integration', () => {
  it('更新调优后下发全局选项并在成功后持久化', async () => {
    const memory = createMemoryStore();
    const { core, fake } = createCore({ settingsStore: memory.store });

    const updated = await core.updateSettings({ tuning: tuningPatch });

    expect(fake.changeGlobalOption).toHaveBeenCalledWith(
      expect.objectContaining({
        'all-proxy': '',
        'max-concurrent-downloads': '9',
        split: '3',
        'max-overall-download-limit': '4096',
        'max-overall-upload-limit': '0',
      }),
    );
    expect(updated.tuning).toEqual(tuningPatch);
    expect(memory.write).toHaveBeenCalledWith(updated);
    expect((await core.getSettings()).tuning.maxConcurrentDownloads).toBe(9);
  });

  it('即时限速方向生效时保留限速值，不写入调优基线', async () => {
    const memory = createMemoryStore();
    const { core, fake } = createCore({
      settingsStore: memory.store,
      getSpeedLimitEffective: () => ({ download: 1024, upload: 0 }),
    });

    await core.updateSettings({ tuning: tuningPatch });

    const options = fake.changeGlobalOption.mock.calls[0][0];
    expect(options['max-overall-download-limit']).toBeUndefined();
    expect(options['max-overall-upload-limit']).toBe('0');
  });

  it('引擎下发失败时返回 502 且不持久化', async () => {
    const memory = createMemoryStore();
    const { core, fake } = createCore({ settingsStore: memory.store });
    fake.changeGlobalOption.mockRejectedValueOnce(new Error('engine down'));

    await expect(
      core.updateSettings({ tuning: tuningPatch }),
    ).rejects.toMatchObject({
      statusCode: 502,
      code: 'ARIA2_SETTINGS_FAILED',
    });
    expect(memory.write).not.toHaveBeenCalled();
  });

  it('持久化失败时返回 500 且不触发设置变更回调', async () => {
    const onSettingsChange = jest.fn();
    const memory = createMemoryStore();
    memory.write.mockRejectedValueOnce(new Error('disk full'));
    const { core } = createCore({
      settingsStore: memory.store,
      onSettingsChange,
    });

    await expect(
      core.updateSettings({ tuning: tuningPatch }),
    ).rejects.toMatchObject({
      statusCode: 500,
      code: 'SETTINGS_PERSIST_FAILED',
    });
    expect(onSettingsChange).not.toHaveBeenCalled();
  });
});
