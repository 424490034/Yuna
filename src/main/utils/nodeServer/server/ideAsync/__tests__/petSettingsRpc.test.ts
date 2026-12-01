// info petSettingsRpc 单测：get/update 动作、补丁校验与快照推送
// info 模拟桌宠设置存储与事件桥（隔离 electron-store 与 Electron 依赖）
const mockUpdateSettings = jest.fn();
const mockBuildSnapshot = jest.fn();
const mockGetSettings = jest.fn();

jest.mock('../../../../petDesktop/petSettingsStore', () => ({
  getPetSettingsStore: () => ({
    getSettings: mockGetSettings,
    updateSettings: mockUpdateSettings,
    buildSnapshot: mockBuildSnapshot,
  }),
}));

const mockPushSnapshot = jest.fn();

jest.mock('../../../../petDesktop/petIdeEventBridge', () => ({
  pushPetSettingsSnapshot: mockPushSnapshot,
}));

import idePetSettingsRpc from '../petSettingsRpc';
import type { PetPackEntry } from '../../../../petDesktop/petPackScanner';

// info 皮肤包扫描 mock（显式标注返回类型，避免空数组推断为 never[]）
const mockCollectPetPacks = jest.fn<PetPackEntry[], []>(() => []);

jest.mock('../../ai/petDesktop/petAssets', () => ({
  collectPetPacks: () => mockCollectPetPacks(),
}));

/** 构造一份合法的皮肤包条目夹具（config 满足 PackConfig 结构） */
function buildPackEntry(root: string, pets: string[]): PetPackEntry {
  return {
    root,
    animUrlBase: `/pet-asset/${root}`,
    memeUrlBase: `/pet-meme/${root}`,
    config: {
      idle: ['idle-a'],
      turn: [],
      drag: [],
      clicks: [],
      moves: {
        default: { minDist: 60, maxDist: 240, margin: 20, leadSec: 2, tailSec: 2 },
        actions: [],
      },
      categories: [],
      events: { balance: [], whisper: [], workStatus: [] },
      pets,
    },
  };
}

// info 辅助函数：构造请求
function buildRequest<T>(body: T) {
  return { requestBody: { body } } as never;
}

/** 基准设置快照（供 mock 返回） */
const baseSnapshot = {
  settings: {
    enabled: true,
    soundEnabled: true,
    soundVolume: 60,
    soundDataUrl: '',
    workOutputBubble: true,
    subagentBubble: true,
    bubbleNotice: true,
    pomodoroEnabled: true,
    pomodoroMinutes: 25,
    nightCareEnabled: true,
    nightCareMinutes: 20,
    theaterEnabled: true,
    size: 260,
    posX: null,
    posY: null,
    clickToIde: true,
    pricing: [],
    pricingCurrency: 'USD',
    usdToCny: 6.6693,
  },
};

describe('petSettingsRpc', () => {
  // info 每次测试前清理 mock
  beforeEach(() => {
    jest.clearAllMocks();
    mockBuildSnapshot.mockReturnValue(baseSnapshot);
    mockGetSettings.mockReturnValue(baseSnapshot.settings);
    mockUpdateSettings.mockReturnValue(baseSnapshot.settings);
  });

  // info get：返回快照
  it('get 动作返回当前设置快照与皮肤包列表', async () => {
    const packEntry = buildPackEntry('pig', ['pig']);
    mockCollectPetPacks.mockReturnValue([packEntry]);
    const result = await idePetSettingsRpc(buildRequest({ action: 'get' }));
    expect(result.ok).toBe(true);
    expect(result.settings).toEqual(baseSnapshot);
    expect(result.packs).toEqual([packEntry]);
    expect(mockBuildSnapshot).toHaveBeenCalledTimes(1);
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });

  // info get：无扫描结果时 packs 为空列表
  it('get 动作在无皮肤包时返回空 packs', async () => {
    mockCollectPetPacks.mockReturnValue([]);
    const result = await idePetSettingsRpc(buildRequest({ action: 'get' }));
    expect(result.ok).toBe(true);
    expect(result.packs).toEqual([]);
  });

  // info 缺省 action 等同 get
  it('缺省 action 视同 get', async () => {
    const result = await idePetSettingsRpc(buildRequest({}));
    expect(result.ok).toBe(true);
    expect(result.settings).toEqual(baseSnapshot);
  });

  // info update：合法补丁写入并推送
  it('update 动作写入合法补丁并推送快照', async () => {
    const merged = {
      ...baseSnapshot.settings,
      soundVolume: 80,
      pomodoroMinutes: 30,
    };
    mockUpdateSettings.mockReturnValue({ settings: merged });
    mockBuildSnapshot.mockReturnValue({ settings: merged });

    const result = await idePetSettingsRpc(
      buildRequest({ action: 'update', patch: { soundVolume: 80, pomodoroMinutes: 30 } }),
    );
    expect(result.ok).toBe(true);
    expect(result.settings?.settings.soundVolume).toBe(80);
    expect(mockUpdateSettings).toHaveBeenCalledWith({ soundVolume: 80, pomodoroMinutes: 30 });
    expect(mockPushSnapshot).toHaveBeenCalledTimes(1);
  });

  // info update：语音播报开关在白名单内（音量改由 TTS 设置统一控制）
  it('update 动作接受语音播报开关', async () => {
    await idePetSettingsRpc(
      buildRequest({
        action: 'update',
        patch: { voiceAnnounceEnabled: false },
      }),
    );
    expect(mockUpdateSettings).toHaveBeenCalledWith({
      voiceAnnounceEnabled: false,
    });
    expect(mockPushSnapshot).toHaveBeenCalledTimes(1);
  });

  // info update：下载通知开关在布尔白名单内
  it('update 动作接受下载通知开关', async () => {
    await idePetSettingsRpc(
      buildRequest({ action: 'update', patch: { downloadNotice: true } }),
    );
    expect(mockUpdateSettings).toHaveBeenCalledWith({ downloadNotice: true });
    expect(mockPushSnapshot).toHaveBeenCalledTimes(1);
  });

  // info update：播报音源优先级在字符串白名单内
  it('update 动作接受播报音源优先级', async () => {
    await idePetSettingsRpc(
      buildRequest({
        action: 'update',
        patch: { voiceAnnounceSourcePriority: 'tts' },
      }),
    );
    expect(mockUpdateSettings).toHaveBeenCalledWith({
      voiceAnnounceSourcePriority: 'tts',
    });
    expect(mockPushSnapshot).toHaveBeenCalledTimes(1);
  });

  // info update：越界数值被剔除（交由存储层默认值兜底语义由白名单保证）
  it('update 动作剔除越界数值字段', async () => {
    await idePetSettingsRpc(
      buildRequest({ action: 'update', patch: { size: 9999, soundVolume: 50 } }),
    );
    expect(mockUpdateSettings).toHaveBeenCalledWith({ soundVolume: 50 });
    expect(mockPushSnapshot).toHaveBeenCalledTimes(1);
  });

  // info update：非法布尔/未知字段全部剔除时拒绝写入（no-valid-fields）
  it('update 动作剔除非法类型与未知字段', async () => {
    const resp = await idePetSettingsRpc(
      buildRequest({
        action: 'update',
        patch: { enabled: 'yes', unknownKey: 1 } as Record<string, unknown>,
      }),
    );
    expect(resp.ok).toBe(false);
    expect(resp.error).toBe('no-valid-fields');
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });

  // info update：soundDataUrl 仅接受 data:audio/ 前缀或空串
  it('update 动作拒绝非音频 dataURL', async () => {
    await idePetSettingsRpc(
      buildRequest({ action: 'update', patch: { soundDataUrl: 'https://evil.example/sound' } }),
    );
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });

  it('update 动作接受空串清空自定义音频', async () => {
    await idePetSettingsRpc(
      buildRequest({ action: 'update', patch: { soundDataUrl: '' } }),
    );
    expect(mockUpdateSettings).toHaveBeenCalledWith({ soundDataUrl: '' });
  });

  // info update：patch 非对象拒绝
  it('update 动作拒绝非对象 patch', async () => {
    const result = await idePetSettingsRpc(
      buildRequest({ action: 'update', patch: 'nope' }),
    );
    expect(result.ok).toBe(false);
    expect(result.error).toBe('invalid-patch');
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });

  // info update：无合法字段拒绝
  it('update 动作在无合法字段时拒绝', async () => {
    const result = await idePetSettingsRpc(
      buildRequest({ action: 'update', patch: { unknownKey: true } }),
    );
    expect(result.ok).toBe(false);
    expect(result.error).toBe('no-valid-fields');
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });

  // info 币种/汇率补丁写入
  it('update 动作接受全局币种与汇率', async () => {
    await idePetSettingsRpc(
      buildRequest({ action: 'update', patch: { pricingCurrency: 'CNY', usdToCny: 7.1 } }),
    );
    expect(mockUpdateSettings).toHaveBeenCalledWith({ pricingCurrency: 'CNY', usdToCny: 7.1 });
  });

  // info 反向汇率按倒数折算为正向汇率落盘
  it('update 动作接受人民币兑美元汇率并折算', async () => {
    await idePetSettingsRpc(
      buildRequest({ action: 'update', patch: { cnyToUsd: 0.2 } }),
    );
    expect(mockUpdateSettings).toHaveBeenCalledWith({ usdToCny: 5 });
  });

  // info 价目条目缺省币种归一为美元
  it('update 动作归一价目条目币种', async () => {
    await idePetSettingsRpc(
      buildRequest({
        action: 'update',
        patch: {
          pricing: [
            { providerId: 'prov-a', modelId: 'gpt-x', input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
            { providerId: 'prov-a', modelId: 'glm-x', currency: 'CNY', input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
          ],
        },
      }),
    );
    const patch = mockUpdateSettings.mock.calls[0]?.[0] as {
      pricing: Array<{ modelId: string; currency: string }>;
    };
    expect(patch.pricing.find((item) => item.modelId === 'gpt-x')?.currency).toBe('USD');
    expect(patch.pricing.find((item) => item.modelId === 'glm-x')?.currency).toBe('CNY');
  });

  // info 汇率未配置时禁止人民币价目
  it('汇率未配置时拒绝人民币价目', async () => {
    mockGetSettings.mockReturnValue({ ...baseSnapshot.settings, usdToCny: 0 });
    const result = await idePetSettingsRpc(
      buildRequest({
        action: 'update',
        patch: {
          pricing: [
            { providerId: 'prov-a', modelId: 'glm-x', currency: 'CNY', input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
          ],
        },
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.error).toBe('currency-rate-required');
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });

  // info 汇率未配置时禁止全局切到人民币
  it('汇率未配置时拒绝全局人民币币种', async () => {
    mockGetSettings.mockReturnValue({ ...baseSnapshot.settings, usdToCny: 0 });
    const result = await idePetSettingsRpc(
      buildRequest({ action: 'update', patch: { pricingCurrency: 'CNY' } }),
    );
    expect(result.ok).toBe(false);
    expect(result.error).toBe('currency-rate-required');
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });

  // info 已存在人民币价目时禁止清空汇率
  it('存在人民币价目时拒绝清空汇率', async () => {
    mockGetSettings.mockReturnValue({
      ...baseSnapshot.settings,
      usdToCny: 6.6693,
      pricing: [{ currency: 'CNY', providerId: 'prov-a', modelId: 'glm-x' }],
    });
    const result = await idePetSettingsRpc(
      buildRequest({ action: 'update', patch: { usdToCny: 0 } }),
    );
    expect(result.ok).toBe(false);
    expect(result.error).toBe('currency-rate-required');
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });

  // info update：结构化配置字段（physics/ai/pets 等）在白名单内并透传存储层
  it('update 动作接受结构化配置字段', async () => {
    const physics = { restitution: 5, gravity: -10 };
    const ai = { chatMemoryRounds: 500 };
    const pets = [{ id: 'b', size: 999 }];
    await idePetSettingsRpc(
      buildRequest({ action: 'update', patch: { physics, ai, pets, environmentCity: '北京' } }),
    );
    expect(mockUpdateSettings).toHaveBeenCalledWith({
      physics,
      ai,
      pets,
      environmentCity: '北京',
    });
    expect(mockPushSnapshot).toHaveBeenCalledTimes(1);
  });

  // info update：字体与通知开关在白名单内
  it('update 动作接受字体与通知开关', async () => {
    await idePetSettingsRpc(
      buildRequest({ action: 'update', patch: { font: 14, notificationsEnabled: false } }),
    );
    expect(mockUpdateSettings).toHaveBeenCalledWith({ font: 14, notificationsEnabled: false });
  });

  // info update：结构字段类型非法时剔除（全部字段被剔除则拒绝写入）
  it('update 动作剔除非法结构字段', async () => {
    const result = await idePetSettingsRpc(
      buildRequest({ action: 'update', patch: { physics: 'nope', pets: 'nope' } }),
    );
    expect(result.ok).toBe(false);
    expect(result.error).toBe('no-valid-fields');
    expect(mockUpdateSettings).not.toHaveBeenCalled();
  });

  // info 未知 action 拒绝
  it('未知 action 返回 invalid-action', async () => {
    const result = await idePetSettingsRpc(
      buildRequest({ action: 'destroy' as never }),
    );
    expect(result.ok).toBe(false);
    expect(result.error).toBe('invalid-action');
  });
});
