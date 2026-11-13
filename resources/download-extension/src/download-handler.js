(function (global) {
  'use strict';

  /**
   * 创建下载接管处理器
   * @param {object} options 依赖
   * @returns {object} 处理器
   */
  function createDownloadHandler(options) {
    var api = options.api;
    var policy = options.policy;
    var bridgeApi = options.bridgeApi;
    var activeDownloads = new Set();

    /** 读取 Cookie 列表 */
    async function readCookies(url) {
      try {
        var parsed = new URL(url);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return [];
        }
        if (!api.cookies) {
          return [];
        }
        var cookies = await api.cookies.getAll({ url: url });
        return cookies.slice(0, 100).map(function (cookie) {
          return { name: cookie.name, value: cookie.value };
        });
      } catch {
        return [];
      }
    }

    /** 提交到本地桥 */
    async function submitPayload(payload) {
      try {
        var config = await options.readConfig();
        var result = await bridgeApi.submitDownload(config, payload);
        options.setBadge('↓');
        await api.storage.local.set({ lastError: '' });
        return { ok: true, taskId: result.taskId };
      } catch (error) {
        if (error.status === 401) {
          await api.storage.local.set({ token: '', clientId: '' });
          options.onAuthFailure();
        }
        await options.rememberError(error.reason, error.message);
        return { ok: false, reason: error.reason, message: error.message };
      }
    }

    /** 处理浏览器原生下载 */
    async function handleDownloadCreated(item) {
      if (!item || typeof item.id !== 'number' || activeDownloads.has(item.id)) {
        return;
      }
      var config = await options.readConfig();
      if (!config.token || !config.autoIntercept) {
        return;
      }
      if (item.byExtensionId && item.byExtensionId === api.runtime.id) {
        return;
      }
      var url = item.finalUrl || item.url || '';
      var verdict = policy.inspectDownloadUrl(url, config.allowPrivate);
      if (verdict.blocked) {
        return;
      }
      activeDownloads.add(item.id);
      try {
        var filename = item.filename
          ? String(item.filename).split(/[\\/]/).pop()
          : policy.filenameFromUrl(url);
        var result = await submitPayload({
          url: url,
          filename: filename || undefined,
          referrer: item.referrer || undefined,
          userAgent: navigator.userAgent,
          cookies: await readCookies(url),
          submitId: String(item.id),
        });
        if (result.ok) {
          try {
            await api.downloads.cancel(item.id);
            await api.downloads.erase({ id: item.id });
          } catch {
            // 浏览器已完成或无法取消时忽略
          }
        }
      } finally {
        activeDownloads.delete(item.id);
      }
    }

    /** 处理右键链接下载 */
    async function handleMenuClick(info) {
      if (info.menuItemId !== options.menuId || !info.linkUrl) {
        return;
      }
      var config = await options.readConfig();
      var verdict = policy.inspectDownloadUrl(info.linkUrl, config.allowPrivate);
      if (verdict.blocked) {
        await options.rememberError(verdict.reason, '该链接不允许下载');
        return;
      }
      if (!config.token) {
        await options.rememberError('invalid-token', '请先在扩展中完成配对');
        return;
      }
      await submitPayload({
        url: info.linkUrl,
        filename: policy.filenameFromUrl(info.linkUrl),
        referrer: info.pageUrl || undefined,
        userAgent: navigator.userAgent,
        cookies: await readCookies(info.linkUrl),
        submitId: 'menu:' + Date.now(),
      });
    }

    return {
      handleDownloadCreated: handleDownloadCreated,
      handleMenuClick: handleMenuClick,
    };
  }

  global.YunaDownloadHandler = { createDownloadHandler: createDownloadHandler };
})(globalThis);
