// info 浏览器中继扩展页面截图：在临时标签中打开地址并截取 PNG
// info 截图结束后立即分离调试器并关闭临时标签，不占用用户已有标签
(function (root) {
  'use strict';

  var scratchPage = root.YunaRelay.scratchPage;

  /** 浏览器调试协议版本 */
  var DEBUGGER_PROTOCOL = '1.3';

  /** 可视尺寸上限（像素） */
  var MAX_VIEWPORT_EDGE = 2000;

  /** 单张截图字节上限（超出后回落缩略图） */
  var MAX_CAPTURE_BYTES = 1500000;

  /** 缩略图长边上限（像素） */
  var THUMBNAIL_MAX_EDGE = 1280;

  /** 缩略图 JPEG 质量（0-100） */
  var THUMBNAIL_QUALITY = 72;

  /** 缩略图最小长边（像素） */
  var MIN_CAPTURE_EDGE = 64;

  /** 计算 base64 数据的原始字节数 */
  function base64ByteLength(data) {
    if (typeof data !== 'string' || data.length === 0) {
      return 0;
    }
    var padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
    return Math.floor((data.length * 3) / 4) - padding;
  }

  /** 归一化字节上限 */
  function normalizeByteBudget(value) {
    var parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return MAX_CAPTURE_BYTES;
    }
    return Math.min(MAX_CAPTURE_BYTES, Math.floor(parsed));
  }

  /** 读取布局视口尺寸 */
  function readLayoutViewport(metrics) {
    if (!metrics || typeof metrics !== 'object') {
      return null;
    }
    var layout = metrics.cssLayoutViewport;
    var width = Number(layout && layout.clientWidth);
    var height = Number(layout && layout.clientHeight);
    if (!(width > 0) || !(height > 0)) {
      return null;
    }
    return { width: width, height: height };
  }

  /** 把截图数据转成结果 */
  function toShotResult(data, mimeType) {
    return { data: data, mimeType: mimeType };
  }

  /**
   * 截取并按字节上限回落缩略图
   * @param {object} chromeApi Chrome 扩展 API
   * @param {object} target 调试器目标
   * @param {{tabId:number,url:string}} page 临时页面
   * @param {{width:number,height:number}|null} viewport 视口
   * @param {number} maxBytes 字节上限
   */
  async function captureBounded(chromeApi, target, viewport, maxBytes) {
    var first = await chromeApi.debugger.sendCommand(target, 'Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    });
    if (!first || typeof first.data !== 'string' || first.data.length === 0) {
      throw new Error('截图未返回图像数据');
    }
    var result = toShotResult(first.data, 'image/png');
    if (base64ByteLength(result.data) <= maxBytes) {
      return result;
    }
    // info 原图超字节上限：先换 JPEG，再按布局视口逐步缩小；回落失败时返回上一张可用图
    try {
      var jpeg = await chromeApi.debugger.sendCommand(target, 'Page.captureScreenshot', {
        format: 'jpeg',
        quality: THUMBNAIL_QUALITY,
        fromSurface: true,
      });
      if (jpeg && typeof jpeg.data === 'string' && jpeg.data.length > 0) {
        result = toShotResult(jpeg.data, 'image/jpeg');
        if (base64ByteLength(result.data) <= maxBytes) {
          return result;
        }
      }
    } catch (error) {
      return result;
    }
    try {
      var metrics = await chromeApi.debugger.sendCommand(target, 'Page.getLayoutMetrics', {});
      var layout = readLayoutViewport(metrics) || viewport;
      if (!layout || !(layout.width > 0) || !(layout.height > 0)) {
        return result;
      }
      var longEdge = Math.max(layout.width, layout.height);
      var minScale = Math.min(1, MIN_CAPTURE_EDGE / longEdge);
      var scale = Math.min(1, THUMBNAIL_MAX_EDGE / longEdge);
      while (true) {
        var scaled = await chromeApi.debugger.sendCommand(target, 'Page.captureScreenshot', {
          format: 'jpeg',
          quality: THUMBNAIL_QUALITY,
          fromSurface: true,
          clip: {
            x: 0,
            y: 0,
            width: layout.width,
            height: layout.height,
            scale: scale,
          },
        });
        if (scaled && typeof scaled.data === 'string' && scaled.data.length > 0) {
          result = toShotResult(scaled.data, 'image/jpeg');
        }
        if (base64ByteLength(result.data) <= maxBytes || scale <= minScale) {
          return result;
        }
        scale = Math.max(minScale, scale * 0.75);
      }
    } catch (error) {
      return result;
    }
  }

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
    var maxBytes = normalizeByteBudget(request.maxBytes);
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
          var shot = await captureBounded(chromeApi, target, viewport, maxBytes);
          return {
            tabId: page.tabId,
            url: page.url,
            mimeType: shot.mimeType,
            data: shot.data,
          };
        } finally {
          await chromeApi.debugger.detach(target).catch(function () {});
        }
      },
    );
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.pageShot = {
    MAX_VIEWPORT_EDGE: MAX_VIEWPORT_EDGE,
    MAX_CAPTURE_BYTES: MAX_CAPTURE_BYTES,
    THUMBNAIL_MAX_EDGE: THUMBNAIL_MAX_EDGE,
    base64ByteLength: base64ByteLength,
    normalizeViewport: normalizeViewport,
    capturePageShot: capturePageShot,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
