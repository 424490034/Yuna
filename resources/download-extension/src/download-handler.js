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
    var submitService = options.submitService;
    var activeDownloads = new Set();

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
        var result = await submitService.submitPayload({
          url: url,
          filename: filename || undefined,
          referrer: item.referrer || undefined,
          userAgent: navigator.userAgent,
          cookies: await submitService.readCookies(url),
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
      await submitService.submitPayload({
        url: info.linkUrl,
        filename: policy.filenameFromUrl(info.linkUrl),
        referrer: info.pageUrl || undefined,
        userAgent: navigator.userAgent,
        cookies: await submitService.readCookies(info.linkUrl),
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
