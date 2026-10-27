// info FeatureSettings 管理页回归测试
// info 校验旧执行模式配置项已下线：仅调用 4 个 Feature 配置接口，界面与保存 payload 均不携带旧字段
import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { NodeIPCServerUrl } from '../../../../../consts/request';

// info useRequest 请求配置（仅测试关心的字段）
interface MockRequestConfig {
  url: string;
  method?: string;
}

// info useRequest 挂钩选项（仅测试关心的字段）
interface MockHookOptions {
  manual?: boolean;
}

// info 页面应调用的 4 个 Feature 配置接口
const EXPECTED_FEATURE_URLS: string[] = [
  NodeIPCServerUrl.FeatureListSettings,
  NodeIPCServerUrl.FeatureUpdateSetting,
  NodeIPCServerUrl.FeatureSetDisableAll,
  NodeIPCServerUrl.FeatureResetSettings,
];

// info 记录 useRequest 收到的请求配置
const mockRequestCalls: MockRequestConfig[] = [];

// info 按请求地址缓存的触发函数
const mockFetchByUrl = new Map<string, jest.Mock>();

// info 获取（并按需创建）指定请求地址的触发函数
const mockGetFetch = (url: string): jest.Mock => {
  const existing = mockFetchByUrl.get(url);
  if (existing) {
    return existing;
  }
  const created = jest.fn().mockResolvedValue({ data: { ok: true } });
  mockFetchByUrl.set(url, created);
  return created;
};

// info Feature 列表接口的固定返回数据
const mockFeatureListResult = {
  data: {
    data: {
      disableAll: false,
      features: [
        {
          name: 'demoFeature',
          displayName: '演示 Feature',
          description: '演示用途',
          enabled: true,
          defaultEnabled: true,
        },
      ],
    },
  },
  loading: false,
};

// info 列表请求触发函数
const mockListFetch = jest.fn();

// info mock useRequest，收集页面实际发出的接口地址并返回固定结果
jest.mock('../../../../../hooks/useRequest', () => ({
  useRequest: (requestConfig: MockRequestConfig, hookOptions: MockHookOptions = {}) => {
    mockRequestCalls.push({ url: requestConfig.url, method: requestConfig.method });
    // info 自动加载的列表请求返回固定数据
    if (hookOptions.manual === false) {
      return [mockFeatureListResult, mockListFetch];
    }
    // info 手动触发的请求返回空结果与独立触发函数
    return [{ loading: false }, mockGetFetch(requestConfig.url)];
  },
}));

import { FeatureSettingsPage } from '../index';

describe('FeatureSettingsPage 执行模式下线', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRequestCalls.length = 0;
    mockFetchByUrl.clear();
  });

  it('只调用 4 个 Feature 配置接口，不读取执行模式相关接口', () => {
    render(<FeatureSettingsPage />);

    // info 读取路径：请求地址集合精确等于 4 个 Feature 配置接口
    const urls = mockRequestCalls.map((call) => call.url);
    expect(urls).toHaveLength(4);
    expect([...urls].sort()).toEqual([...EXPECTED_FEATURE_URLS].sort());

    // info 统一 POST 通信
    expect(mockRequestCalls.every((call) => call.method === 'post')).toBe(true);

    // info 不存在 featureChatParams / 执行模式相关接口调用
    expect(urls.some((url) => /feature-agent|execution|plan-?session|chat-?params/i.test(url))).toBe(
      false,
    );
  });

  it('渲染后不存在执行模式 / 计划模式入口，交互角色仅 switch 与 button', () => {
    const { container } = render(<FeatureSettingsPage />);

    // info 页面主体正常渲染
    expect(screen.getByText('Feature 设置')).toBeInTheDocument();

    // info 不出现执行模式 / 计划模式入口文案
    expect(screen.queryByText(/执行模式|计划模式/)).toBeNull();

    // info 无下拉、文本框、单选等额外交互入口
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    expect(screen.queryAllByRole('listbox')).toHaveLength(0);
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(container.querySelector('select')).toBeNull();

    // info 交互角色仅限 2 个开关 + 1 个重置按钮
    expect(screen.getAllByRole('switch')).toHaveLength(2);
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('单个 Feature 开关保存 payload 不含旧字段', async () => {
    render(<FeatureSettingsPage />);

    // info 按 Feature 名称定位条目容器内的开关（避免数组下标）
    const featureName = screen.getByText('演示 Feature');
    const featureRow = featureName.closest('div')?.parentElement?.parentElement as HTMLElement;
    fireEvent.click(within(featureRow).getByRole('switch'));

    const updateFetch = mockGetFetch(NodeIPCServerUrl.FeatureUpdateSetting);
    await waitFor(() => expect(updateFetch).toHaveBeenCalledTimes(1));

    // info payload 严格等于 name/enabled，出现旧字段会失败
    expect(updateFetch).toHaveBeenCalledWith({
      data: { name: 'demoFeature', enabled: false },
    });
  });

  it('全局禁用保存 payload 不含旧字段', async () => {
    render(<FeatureSettingsPage />);

    // info 按「全局启用」文案定位全局开关（避免数组下标）
    const globalSwitch = within(
      screen.getByText(/全局启用/).parentElement as HTMLElement,
    ).getByRole('switch');
    fireEvent.click(globalSwitch);

    const setDisableAllFetch = mockGetFetch(NodeIPCServerUrl.FeatureSetDisableAll);
    await waitFor(() => expect(setDisableAllFetch).toHaveBeenCalledTimes(1));

    // info payload 严格等于 disableAll，出现旧字段会失败
    expect(setDisableAllFetch).toHaveBeenCalledWith({ data: { disableAll: true } });
  });
});
