// info Edge Electron 设置处理器单元测试：网络策略校验、规范化与 wire 下发

import type { EdgeElectronSettingsResetProps, EdgeElectronSettingsUpdateProps } from '../settings';
import { updateSettings, resetSettings } from '../settings';
import { EdgeElectronSettingsStore } from '../../../store/edge/settings';
import { setEdgeNetworkConfigProvider } from '../../../../aiRuntime/agents/edge/edgePlaywright/edgePlaywrightWire';
import type { EdgeElectronSettingsModel } from '../../../types/edge/settings';

// info mock 设置存储：隔离数据库层，聚焦策略校验与下发逻辑（工厂内联创建，规避 mock 提升时序问题）
jest.mock('../../../store/edge/settings', () => ({
  EdgeElectronSettingsStore: {
    queryOrCreate: jest.fn(),
    updateSettings: jest.fn(),
    resetSettings: jest.fn(),
    toDTO: jest.fn((model: unknown) => model),
  },
}));

// info mock edgePlaywrightWire：避免引入 electron；断言 provider 注册被调用
jest.mock('../../../../aiRuntime/agents/edge/edgePlaywright/edgePlaywrightWire', () => ({
  setEdgeNetworkConfigProvider: jest.fn(),
}));

// info 从被 mock 的模块取回同一 jest.fn 实例
const storeMock = jest.mocked(EdgeElectronSettingsStore, { shallow: true });

// info 获取被 mock 的 provider 注册函数（运行时为 jest.fn，需包装以获得 mock 能力）
const providerMock = jest.mocked(setEdgeNetworkConfigProvider);

// info 构造落库模型辅助（DB 层布尔以 0/1 数字表达，测试桩传 DTO 风格值时按模型断言）
function asModel(value: Record<string, unknown>): EdgeElectronSettingsModel {
  return value as unknown as EdgeElectronSettingsModel;
}

// info 构造请求体辅助（handler 仅消费 requestBody.body.data，Express 附加字段以类型断言省略）
function makeRequest(data: unknown): EdgeElectronSettingsUpdateProps {
  return { requestBody: { body: { data } } } as unknown as EdgeElectronSettingsUpdateProps;
}

beforeEach(() => {
  storeMock.queryOrCreate.mockReset();
  storeMock.updateSettings.mockReset();
  storeMock.resetSettings.mockReset();
  providerMock.mockClear();
});

describe('updateSettings 网络策略', () => {
  // info 域名规范化：剥协议/路径/端口并小写去重
  it('应该规范化域名列表后落盘并下发', async () => {
    storeMock.updateSettings.mockResolvedValue(asModel({
      networkFilterEnabled: true,
      allowedDomains: ['example.com', '*.example.org'],
      deniedDomains: ['bad.com'],
    }));
    // info 落盘后 handler 会重读库下发最新策略
    storeMock.queryOrCreate.mockResolvedValue(asModel({
      networkFilterEnabled: true,
      allowedDomains: ['example.com', '*.example.org'],
      deniedDomains: ['bad.com'],
    }));

    await updateSettings(
      makeRequest({
        networkFilterEnabled: true,
        allowedDomains: ['HTTPS://Example.com/path', '*.EXAMPLE.org:8080', 'example.com'],
        deniedDomains: ['bad.com'],
      }),
    );

    // info 落盘补丁应为规范化后的列表
    expect(storeMock.updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        networkFilterEnabled: true,
        allowedDomains: ['example.com', '*.example.org'],
        deniedDomains: ['bad.com'],
      }),
    );
    // info 下发 provider 返回最新 DTO
    const lastProvider = providerMock.mock.calls.at(-1)?.[0] as () => unknown;
    expect(lastProvider()).toMatchObject({
      enabled: true,
      allowed: ['example.com', '*.example.org'],
    });
  });

  // info 非法输入应拒绝
  it('空域名条目应抛出校验错误', async () => {
    await expect(updateSettings(makeRequest({ allowedDomains: ['  '] }))).rejects.toThrow();
    expect(storeMock.updateSettings).not.toHaveBeenCalled();
  });
});

describe('resetSettings 网络策略', () => {
  // info 重置后策略应回到默认（关闭=放行一切）
  it('重置后应下发关闭状态的默认策略', async () => {
    storeMock.resetSettings.mockResolvedValue(asModel({
      networkFilterEnabled: false,
      allowedDomains: [],
      deniedDomains: [],
    }));
    // info 重置后 handler 会重读库下发默认策略
    storeMock.queryOrCreate.mockResolvedValue(asModel({
      networkFilterEnabled: false,
      allowedDomains: [],
      deniedDomains: [],
    }));

    await resetSettings({} as unknown as EdgeElectronSettingsResetProps);

    const lastProvider = providerMock.mock.calls.at(-1)?.[0] as () => unknown;
    expect(lastProvider()).toEqual({ allowed: [], denied: [], enabled: false });
  });
});
