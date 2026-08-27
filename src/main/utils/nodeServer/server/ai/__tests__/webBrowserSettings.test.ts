// info Web Browser 设置同步端点处理器单元测试
// info 测试设置的加载、保存和重置（含 AI 网络策略字段落盘与下发）

import {
  webBrowserSettingsSaveHandler,
  webBrowserSettingsLoadHandler,
  webBrowserSettingsResetHandler,
  clearWebBrowserSettings,
} from '../webBrowserSettings';
// info 经 mock 后导入下发函数（jest.mock 置换模块实现，规避 electron 依赖）
import { setEdgeNetworkConfigProvider } from '../../../../aiRuntime/agents/edge/edgePlaywright/edgePlaywrightWire';

// info mock edgePlaywrightWire：避免测试环境引入 electron 依赖
// info 注意 jest.mock 相对路径以当前测试文件所在目录解析（__tests__ 比 handler 多一层）
jest.mock('../../../../aiRuntime/agents/edge/edgePlaywright/edgePlaywrightWire', () => ({
  setEdgeNetworkConfigProvider: jest.fn(),
}));

// info 下发函数的测试断言视图
const providerMock = setEdgeNetworkConfigProvider as unknown as jest.Mock;

// info 辅助函数：创建请求体
function makeRequest(body: unknown) {
  return { requestBody: { body } };
}

describe('webBrowserSettings', () => {
  // info 每个测试前清空存储
  beforeEach(async () => {
    await clearWebBrowserSettings();
  });

  describe('webBrowserSettingsLoadHandler', () => {
    // info 加载默认设置
    it('应该在首次加载时返回默认设置', async () => {
      const result = await webBrowserSettingsLoadHandler();

      expect(result.settings).toBeDefined();
      expect(result.settings.id).toBe('default');
      expect(result.settings.zoomFactor).toBe(1.0);
      expect(result.settings.spellCheckEnabled).toBe(true);
      expect(result.settings.javascriptEnabled).toBe(true);
      expect(result.settings.imagesEnabled).toBe(true);
    });
  });

  describe('webBrowserSettingsSaveHandler', () => {
    // info 保存设置
    it('应该保存设置', async () => {
      const result = await webBrowserSettingsSaveHandler(
        makeRequest({ zoomFactor: 1.5, spellCheckEnabled: false }),
      );

      expect(result.settings.zoomFactor).toBe(1.5);
      expect(result.settings.spellCheckEnabled).toBe(false);
      // info 未修改的字段保持默认值
      expect(result.settings.javascriptEnabled).toBe(true);
    });

    // info 部分更新
    it('应该支持部分更新', async () => {
      await webBrowserSettingsSaveHandler(
        makeRequest({ zoomFactor: 2.0 }),
      );

      const result = await webBrowserSettingsSaveHandler(
        makeRequest({ openLinkExternal: true }),
      );

      expect(result.settings.zoomFactor).toBe(2.0);
      expect(result.settings.openLinkExternal).toBe(true);
    });

    // info 保存搜索引擎
    it('应该保存搜索引擎', async () => {
      const result = await webBrowserSettingsSaveHandler(
        makeRequest({ searchEngine: 'https://duckduckgo.com/?q=' }),
      );

      expect(result.settings.searchEngine).toBe('https://duckduckgo.com/?q=');
    });

    // info 保存主页
    it('应该保存主页', async () => {
      const result = await webBrowserSettingsSaveHandler(
        makeRequest({ homepage: 'https://example.com' }),
      );

      expect(result.settings.homepage).toBe('https://example.com');
    });

    // info zoomFactor 边界校验
    it('应该在 zoomFactor 超出范围时校验失败', async () => {
      await expect(
        webBrowserSettingsSaveHandler(makeRequest({ zoomFactor: 5.0 })),
      ).rejects.toThrow();
    });
  });

  describe('webBrowserSettingsResetHandler', () => {
    // info 重置为默认设置
    it('应该重置为默认设置', async () => {
      await webBrowserSettingsSaveHandler(
        makeRequest({ zoomFactor: 2.0, spellCheckEnabled: false }),
      );

      const result = await webBrowserSettingsResetHandler();

      expect(result.settings.zoomFactor).toBe(1.0);
      expect(result.settings.spellCheckEnabled).toBe(true);
    });
  });

  describe('网络策略（networkFilter）', () => {
    // info 每个测试前清空下发记录
    beforeEach(() => {
      providerMock.mockClear();
    });

    // info 加载时下发默认策略（关闭 = 放行一切）
    it('首次加载应返回关闭状态的默认策略并下发到 edge wire', async () => {
      const result = await webBrowserSettingsLoadHandler();

      expect(result.settings.networkFilterEnabled).toBe(false);
      expect(result.settings.allowedDomains).toEqual([]);
      expect(result.settings.deniedDomains).toEqual([]);
      expect(providerMock).toHaveBeenCalled();
    });

    // info 保存策略字段并持久化
    it('应该保存网络策略字段并触发下发', async () => {
      const result = await webBrowserSettingsSaveHandler(
        makeRequest({
          networkFilterEnabled: true,
          allowedDomains: ['example.com'],
          deniedDomains: ['malicious.com'],
        }),
      );

      expect(result.settings.networkFilterEnabled).toBe(true);
      expect(result.settings.allowedDomains).toEqual(['example.com']);
      expect(result.settings.deniedDomains).toEqual(['malicious.com']);
      // info 最后一次下发的配置即最新值
      const lastProvider = providerMock.mock.calls.at(-1)?.[0] as () => unknown;
      expect(lastProvider()).toEqual({
        allowed: ['example.com'],
        denied: ['malicious.com'],
        enabled: true,
      });
    });

    // info 重置后策略回到默认并重新下发
    it('重置后网络策略应回到默认（关闭）并重新下发', async () => {
      await webBrowserSettingsSaveHandler(
        makeRequest({ networkFilterEnabled: true, deniedDomains: ['a.com'] }),
      );
      providerMock.mockClear();

      const result = await webBrowserSettingsResetHandler();

      expect(result.settings.networkFilterEnabled).toBe(false);
      expect(result.settings.deniedDomains).toEqual([]);
      const lastProvider = providerMock.mock.calls.at(-1)?.[0] as () => unknown;
      expect(lastProvider()).toMatchObject({ enabled: false, denied: [] });
    });

    // info 存量旧数据缺新字段时兜底为默认值
    it('加载存量数据缺网络字段时应兜底为默认值', async () => {
      // info 先保存一条不含网络字段的设置
      await webBrowserSettingsSaveHandler(makeRequest({ zoomFactor: 1.5 }));
      // info 清空下发记录，仅观察加载行为
      providerMock.mockClear();

      const result = await webBrowserSettingsLoadHandler();

      expect(result.settings.zoomFactor).toBe(1.5);
      expect(result.settings.networkFilterEnabled).toBe(false);
      expect(Array.isArray(result.settings.allowedDomains)).toBe(true);
    });
  });
});