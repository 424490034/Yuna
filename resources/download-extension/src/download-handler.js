(function (global) {
  'use strict';

  /**
   * 创建右键下载处理器
   * @param {object} options 依赖
   * @returns {object} 处理器
   */
  function createDownloadHandler(options) {
    var api = options.api;
    var policy = options.policy;

    /**
     * 判断是否浏览器可回退地址
     * @param {string} url 下载地址
     * @returns {boolean} 是否可回退
     */
    function canFallback(url) {
      return (
        url.indexOf('http://') === 0 || url.indexOf('https://') === 0
      );
    }

    /** 处理右键链接下载 */
    async function handleMenuClick(info) {
      if (info.menuItemId !== options.menuId || !info.linkUrl) {
        return;
      }
      var config = await options.readConfig();
      // info 页面内生成的 blob/data 地址下载器无法访问，直接引导浏览器原生下载
      if (!policy.isAllowedScheme(info.linkUrl)) {
        await options.rememberError(
          'unsupported-protocol',
          '页面内生成的视频流无法交给下载器，请在浏览器中直接下载',
        );
        return;
      }
      var verdict = policy.inspectDownloadUrl(
        info.linkUrl,
        config.allowPrivate,
      );
      if (verdict.blocked) {
        await options.rememberError(verdict.reason, '该链接不允许下载');
        return;
      }
      if (!config.token) {
        await options.rememberError('invalid-token', '请先在扩展中完成配对');
        return;
      }
      var target = global.YunaTakeover.normalizeTarget({
        url: info.linkUrl,
        referrer: info.pageUrl,
        origin: 'context-menu',
      });
      var takeoverConfig = await options.getTakeoverConfig();
      if (takeoverConfig.downloadMode === 'confirm') {
        await options.confirmation.request(target);
        return;
      }
      var result = await options.handoff.submitTarget(
        target,
        options.handoff.defaultOptions(target),
      );
      if (result.kind === 'accepted') {
        options.setBadge('↓');
        return;
      }
      if (result.kind === 'failed' && canFallback(target.url)) {
        try {
          options.handoff.markFallback(target.url);
          await api.downloads.download({ url: target.url });
          options.setBadge('');
          return;
        } catch {
          // 浏览器回退失败时保留错误
        }
      }
      await options.rememberError(
        result.reason || 'submit-failed',
        result.message || '下载提交失败',
      );
    }

    return { handleMenuClick: handleMenuClick };
  }

  global.YunaDownloadHandler = { createDownloadHandler: createDownloadHandler };
})(globalThis);
