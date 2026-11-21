// info 浏览器中继扩展截图：可见区域与指定区域裁剪
// info 截图始终隐藏页面内中继提示层，避免把提示画进图片
(function (root) {
  'use strict';

  var protocol = root.YunaRelay.protocol;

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

  /** 截取窗口可见区域 */
  async function captureVisible(windowId) {
    var dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    var bitmap = await decode(dataUrl);
    try {
      return toImage(dataUrl, bitmap.width, bitmap.height);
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
  async function captureRect(windowId, rect, viewport) {
    var dataUrl = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    var bitmap = await decode(dataUrl);
    try {
      var scaleX = viewport.width > 0 ? bitmap.width / viewport.width : 1;
      var scaleY = viewport.height > 0 ? bitmap.height / viewport.height : 1;
      var left = Math.max(0, Math.round(rect.x * scaleX));
      var top = Math.max(0, Math.round(rect.y * scaleY));
      var width = Math.max(1, Math.min(bitmap.width - left, Math.round(rect.width * scaleX)));
      var height = Math.max(1, Math.min(bitmap.height - top, Math.round(rect.height * scaleY)));
      var canvas = new OffscreenCanvas(width, height);
      var context = canvas.getContext('2d');
      if (!context) {
        throw new Error('当前环境不支持 2D 画布');
      }
      context.drawImage(bitmap, left, top, width, height, 0, 0, width, height);
      var blob = await canvas.convertToBlob({ type: 'image/png' });
      var data = toBase64(new Uint8Array(await blob.arrayBuffer()));
      return {
        image: { type: 'image', data: data, mimeType: 'image/png' },
        width: width,
        height: height,
      };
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
        return captureRect(tab.windowId, options.rect, options.viewport);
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
      return captureVisible(tab.windowId);
    });
    return Object.assign({}, png, {
      tabId: tabId,
      url: typeof tab.url === 'string' ? tab.url : '',
    });
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.capture = {
    captureVisible: captureVisible,
    captureRect: captureRect,
    captureTab: captureTab,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
