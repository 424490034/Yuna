// info 浏览器中继扩展截图：可见区域与指定区域裁剪
// info 截图始终隐藏页面内中继提示层，避免把提示画进图片
(function (root) {
  'use strict';

  var protocol = root.YunaRelay.protocol;

  /** 单张截图字节上限（超出后回落缩略图） */
  var MAX_CAPTURE_BYTES = 1500000;

  /** 缩略图长边上限（像素） */
  var THUMBNAIL_MAX_EDGE = 1280;

  /** 缩略图 JPEG 质量（0-1） */
  var THUMBNAIL_QUALITY = 0.72;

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

  /** 把字节转 base64 */
  function toBase64(bytes) {
    var binary = '';
    for (var start = 0; start < bytes.length; start += 0x8000) {
      binary += String.fromCharCode.apply(null, bytes.subarray(start, start + 0x8000));
    }
    return btoa(binary);
  }

  /** 解码 data URL 为位图 */
  async function decode(dataUrl) {
    var response = await fetch(dataUrl);
    var blob = await response.blob();
    return createImageBitmap(blob);
  }

  /** 截图时隐藏页面提示层 */
  async function withOverlayHidden(tabId, capture) {
    var hidden = false;
    try {
      await chrome.tabs.sendMessage(tabId, { omp: 'overlay', op: 'hide' }, { frameId: 0 });
      hidden = true;
    } catch (error) {
      hidden = false;
    }
    try {
      return await capture();
    } finally {
      if (hidden) {
        await chrome.tabs
          .sendMessage(tabId, { omp: 'overlay', op: 'show' }, { frameId: 0 })
          .catch(function () {});
      }
    }
  }

  /** 把 data URL 转成图片内容 */
  function toImage(dataUrl, width, height) {
    var comma = dataUrl.indexOf(',');
    return {
      image: {
        type: 'image',
        data: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
        mimeType: 'image/png',
      },
      width: width,
      height: height,
    };
  }

  /**
   * 把位图区域编码为目标尺寸
   * @param {ImageBitmap} bitmap 位图
   * @param {{x:number,y:number,width:number,height:number}} region 源区域
   * @param {number} width 输出宽
   * @param {number} height 输出高
   * @param {string} mimeType 输出 MIME
   * @param {number} [quality] JPEG 质量（0-1）
   */
  async function encodeRegion(bitmap, region, width, height, mimeType, quality) {
    var canvas = new OffscreenCanvas(width, height);
    var context = canvas.getContext('2d');
    if (!context) {
      throw new Error('当前环境不支持 2D 画布');
    }
    context.drawImage(
      bitmap,
      region.x,
      region.y,
      region.width,
      region.height,
      0,
      0,
      width,
      height,
    );
    var options = mimeType === 'image/jpeg' ? { type: mimeType, quality: quality } : { type: mimeType };
    var blob = await canvas.convertToBlob(options);
    return {
      data: toBase64(new Uint8Array(await blob.arrayBuffer())),
      width: width,
      height: height,
      mimeType: mimeType,
    };
  }

  /**
   * 超字节上限时把位图区域回落为 JPEG 缩略图
   * @param {ImageBitmap} bitmap 位图
   * @param {{x:number,y:number,width:number,height:number}} region 源区域
   * @param {number} maxBytes 字节上限
   */
  async function encodeThumbnail(bitmap, region, maxBytes) {
    var longEdge = Math.max(region.width, region.height);
    var minScale = Math.min(1, MIN_CAPTURE_EDGE / longEdge);
    var scale = Math.min(1, THUMBNAIL_MAX_EDGE / longEdge);
    while (true) {
      var width = Math.max(1, Math.round(region.width * scale));
      var height = Math.max(1, Math.round(region.height * scale));
      var encoded = await encodeRegion(
        bitmap,
        region,
        width,
        height,
        'image/jpeg',
        THUMBNAIL_QUALITY,
      );
      if (base64ByteLength(encoded.data) <= maxBytes || scale <= minScale) {
        return encoded;
      }
      scale = Math.max(minScale, scale * 0.75);
    }
  }

  /** 截取窗口可见区域（超字节上限时只回传缩略图） */
  async function captureVisible(windowId, maxBytes) {
    var budget = normalizeByteBudget(maxBytes);
    var dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    var bitmap = await decode(dataUrl);
    try {
      var sourceData = dataUrl.slice(dataUrl.indexOf(',') + 1);
      if (base64ByteLength(sourceData) <= budget) {
        return toImage(dataUrl, bitmap.width, bitmap.height);
      }
      // info 缩略回落失败时退回原图，保证截图动作仍可用
      try {
        var encoded = await encodeThumbnail(
          bitmap,
          { x: 0, y: 0, width: bitmap.width, height: bitmap.height },
          budget,
        );
        return {
          image: { type: 'image', data: encoded.data, mimeType: encoded.mimeType },
          width: encoded.width,
          height: encoded.height,
        };
      } catch (error) {
        return toImage(dataUrl, bitmap.width, bitmap.height);
      }
    } finally {
      bitmap.close();
    }
  }

  /**
   * 按页面 CSS 像素裁剪可见区域
   * @param {number} windowId 窗口 id
   * @param {{x:number,y:number,width:number,height:number}} rect 裁剪矩形
   * @param {{width:number,height:number}} viewport 页面视口
   */
  async function captureRect(windowId, rect, viewport, maxBytes) {
    var budget = normalizeByteBudget(maxBytes);
    var dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    var bitmap = await decode(dataUrl);
    try {
      var scaleX = viewport.width > 0 ? bitmap.width / viewport.width : 1;
      var scaleY = viewport.height > 0 ? bitmap.height / viewport.height : 1;
      var left = Math.max(0, Math.round(rect.x * scaleX));
      var top = Math.max(0, Math.round(rect.y * scaleY));
      var width = Math.max(1, Math.min(bitmap.width - left, Math.round(rect.width * scaleX)));
      var height = Math.max(1, Math.min(bitmap.height - top, Math.round(rect.height * scaleY)));
      var region = { x: left, y: top, width: width, height: height };
      var png = await encodeRegion(bitmap, region, width, height, 'image/png');
      if (base64ByteLength(png.data) <= budget) {
        return {
          image: { type: 'image', data: png.data, mimeType: png.mimeType },
          width: png.width,
          height: png.height,
        };
      }
      // info 缩略回落失败时返回已编码的 PNG，保证区域截图仍可用
      try {
        var thumb = await encodeThumbnail(bitmap, region, budget);
        return {
          image: { type: 'image', data: thumb.data, mimeType: thumb.mimeType },
          width: thumb.width,
          height: thumb.height,
        };
      } catch (error) {
        return {
          image: { type: 'image', data: png.data, mimeType: png.mimeType },
          width: png.width,
          height: png.height,
        };
      }
    } finally {
      bitmap.close();
    }
  }

  /**
   * 截取标签图片
   * @param {number} tabId 标签 id
   * @param {{mode:string, rect?:object, viewport?:object}} options 截图选项
   */
  async function captureTab(tabId, options) {
    var tab = await chrome.tabs.get(tabId);
    if (tab.active !== true) {
      await chrome.tabs.update(tabId, { active: true });
    }
    var mode = options && options.mode ? options.mode : 'viewport';
    if (mode === 'region') {
      if (!options.rect || !options.viewport) {
        throw new Error('区域截图缺少矩形或视口信息');
      }
      var cropped = await withOverlayHidden(tabId, function () {
        return captureRect(tab.windowId, options.rect, options.viewport, options.maxBytes);
      });
      return Object.assign({}, cropped, {
        tabId: tabId,
        url: typeof tab.url === 'string' ? tab.url : '',
      });
    }
    if (mode !== 'viewport') {
      throw new Error('元素截图需要页面提示层支持');
    }
    var png = await withOverlayHidden(tabId, function () {
      return captureVisible(tab.windowId, options.maxBytes);
    });
    return Object.assign({}, png, {
      tabId: tabId,
      url: typeof tab.url === 'string' ? tab.url : '',
    });
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.capture = {
    MAX_CAPTURE_BYTES: MAX_CAPTURE_BYTES,
    THUMBNAIL_MAX_EDGE: THUMBNAIL_MAX_EDGE,
    base64ByteLength: base64ByteLength,
    captureVisible: captureVisible,
    captureRect: captureRect,
    captureTab: captureTab,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
