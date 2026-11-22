// info 浏览器中继扩展页面截图：在临时标签中打开地址并截取 PNG
// info 截图结束后立即分离调试器并关闭临时标签，不占用用户已有标签
(function (root) {
  'use strict';

  var scratchPage = root.YunaRelay.scratchPage;

  /** 浏览器调试协议版本 */
  var DEBUGGER_PROTOCOL = '1.3';

  /** 可视尺寸上限（像素） */
  var MAX_VIEWPORT_EDGE = 2000;

  /** 归一化可视尺寸 */
  function normalizeViewport(viewport) {
    if (!viewport || typeof viewport !== 'object') {
      return null;
    }
    var width = Number(viewport.width);
    var height = Number(viewport.height);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
      return null;
    }
    return {
      width: Math.min(width, MAX_VIEWPORT_EDGE),
      height: Math.min(height, MAX_VIEWPORT_EDGE),
    };
  }

  /**
   * 截取页面首屏
   * @param {object} chromeApi Chrome 扩展 API
   * @param {{url:string, viewport?:object, timeoutMs?:number}} request 截图请求
   * @returns {Promise<{tabId:number,url:string,mimeType:string,data:string}>} 截图结果
   */
  async function capturePageShot(chromeApi, request) {
    var viewport = normalizeViewport(request.viewport);
    return await scratchPage.withScratchPage(
      chromeApi,
      { url: request.url, active: false, timeoutMs: request.timeoutMs },
      async function (page) {
        var target = { tabId: page.tabId };
        await chromeApi.debugger.attach(target, DEBUGGER_PROTOCOL);
        try {
          await chromeApi.debugger.sendCommand(target, 'Page.enable', {});
          if (viewport) {
            await chromeApi.debugger.sendCommand(target, 'Emulation.setDeviceMetricsOverride', {
              width: viewport.width,
              height: viewport.height,
              deviceScaleFactor: 1,
              mobile: false,
            });
          }
          var shot = await chromeApi.debugger.sendCommand(target, 'Page.captureScreenshot', {
            format: 'png',
            fromSurface: true,
          });
          if (!shot || typeof shot.data !== 'string' || shot.data.length === 0) {
            throw new Error('截图未返回图像数据');
          }
          return { tabId: page.tabId, url: page.url, mimeType: 'image/png', data: shot.data };
        } finally {
          await chromeApi.debugger.detach(target).catch(function () {});
        }
      },
    );
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.pageShot = {
    MAX_VIEWPORT_EDGE: MAX_VIEWPORT_EDGE,
    normalizeViewport: normalizeViewport,
    capturePageShot: capturePageShot,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
