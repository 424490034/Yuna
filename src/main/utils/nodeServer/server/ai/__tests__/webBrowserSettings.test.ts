// info Web Browser 设置同步端点处理器单元测试
// info 测试设置的加载、保存和重置

import {
  webBrowserSettingsSaveHandler,
  webBrowserSettingsLoadHandler,
  webBrowserSettingsResetHandler,
  clearWebBrowserSettings,
} from '../webBrowserSettings';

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
});