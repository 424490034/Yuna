// info 离屏 GIF 导出封装：服务工作线程按需创建离屏文档并把截图帧编码为 GIF 字节
// info 面板经消息协议调用，编码并发请求串行执行，避免多个离屏文档争用画布
(function (root) {
  'use strict';

  /** 离屏文档地址 */
  var OFFSCREEN_PAGE = 'offscreen.html';

  /** 服务工作线程发给离屏文档的编码消息名 */
  var ENCODE_GIF = 'encode-gif';

  /** 面板发给服务工作线程的编码消息名 */
  var PANEL_ENCODE_GIF = 'panel-encode-gif';

  /** GIF 媒体类型 */
  var GIF_MIME = 'image/gif';

  /** 单次编码默认超时（毫秒） */
  var DEFAULT_TIMEOUT_MS = 120000;

  /** 编码队列，保证同一时刻只用一个离屏文档 */
  var encoding = Promise.resolve();

  /** 是否已安装面板消息入口 */
  var installed = false;

  /** 进行中的编码数量 */
  var pending = 0;

  /**
   * 把字节转成 base64
   * @param {Uint8Array} bytes 字节
   * @returns {string} base64
   */
  function bytesToBase64(bytes) {
    var binary = '';
    var chunk = 0x8000;
    for (var index = 0; index < bytes.length; index += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(index, index + chunk));
    }
    return btoa(binary);
  }

  /**
   * 把一帧像素归一为 base64
   * @param {object} frame 帧
   * @returns {object} 可序列化帧
   */
  function normalizeFrame(frame) {
    if (!frame || typeof frame !== 'object') {
      throw new Error('GIF 帧格式不合法');
    }
    var width = typeof frame.width === 'number' ? Math.floor(frame.width) : 0;
    var height = typeof frame.height === 'number' ? Math.floor(frame.height) : 0;
    if (width <= 0 || height <= 0) {
      throw new Error('GIF 帧缺少合法尺寸');
    }
    var data = frame.data;
    var encoded;
    if (typeof data === 'string') {
      encoded = data;
    } else if (data instanceof Uint8ClampedArray || data instanceof Uint8Array) {
      encoded = bytesToBase64(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    } else if (data instanceof ArrayBuffer) {
      encoded = bytesToBase64(new Uint8Array(data));
    } else if (Array.isArray(data)) {
      encoded = bytesToBase64(Uint8Array.from(data));
    } else {
      throw new Error('GIF 帧缺少像素数据');
    }
    return {
      data: encoded,
      width: width,
      height: height,
      delayMs: typeof frame.delayMs === 'number' ? frame.delayMs : 800,
    };
  }

  /**
   * 把帧序列归一为可序列化结构
   * @param {Array<object>} frames 帧序列
   * @returns {Array<object>} 可序列化帧
   */
  function normalizeFrames(frames) {
    if (!Array.isArray(frames) || frames.length === 0) {
      throw new Error('没有可导出的截图帧');
    }
    return frames.map(normalizeFrame);
  }

  /**
   * 确认离屏文档已创建
   * @returns {Promise<void>} 创建完成
   */
  async function ensureOffscreen() {
    if (!chrome.offscreen) {
      throw new Error('当前浏览器不支持离屏文档');
    }
    var contexts = [];
    if (chrome.runtime.getContexts) {
      contexts = await chrome.runtime.getContexts({
        contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
        documentUrls: [chrome.runtime.getURL(OFFSCREEN_PAGE)],
      });
    } else if (chrome.offscreen.hasDocument) {
      contexts = (await chrome.offscreen.hasDocument()) ? [true] : [];
    }
    if (contexts.length > 0) {
      return;
    }
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_PAGE,
      reasons: [chrome.offscreen.Reason.BLOBS],
      justification: 'Compose and encode a GIF from captured screenshot frames',
    });
  }

  /**
   * 关闭离屏文档
   * @returns {Promise<void>} 关闭完成
   */
  async function closeOffscreen() {
    try {
      await chrome.offscreen.closeDocument();
    } catch (error) {
      // 文档可能已被浏览器关闭
    }
  }

  /**
   * 给编码请求加超时
   * @param {Promise<*>} promise 请求
   * @param {number} timeoutMs 超时毫秒
   * @returns {Promise<*>} 请求结果
   */
  function withTimeout(promise, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        reject(new Error('GIF 编码超时'));
      }, timeoutMs);
      promise.then(
        function (value) {
          clearTimeout(timer);
          resolve(value);
        },
        function (error) {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  /**
   * 执行一次离屏编码
   * @param {Array<object>} frames 帧序列
   * @param {number} timeoutMs 超时毫秒
   * @returns {Promise<object>} 编码结果
   */
  async function runEncode(frames, timeoutMs) {
    await ensureOffscreen();
    try {
      var reply = await withTimeout(
        chrome.runtime.sendMessage({ yuna: ENCODE_GIF, frames: frames }),
        timeoutMs,
      );
      if (!reply) {
        throw new Error('GIF 编码器没有回执');
      }
      if (reply.ok !== true) {
        throw new Error(typeof reply.error === 'string' ? reply.error : 'GIF 编码失败');
      }
      return {
        mime: typeof reply.mime === 'string' ? reply.mime : GIF_MIME,
        base64: typeof reply.base64 === 'string' ? reply.base64 : '',
        byteLength: typeof reply.byteLength === 'number' ? reply.byteLength : 0,
      };
    } finally {
      await closeOffscreen();
    }
  }

  /**
   * 编码截图帧为 GIF
   * @param {Array<object>} frames 帧序列
   * @param {{timeoutMs?: number}} options 选项
   * @returns {Promise<object>} 编码结果（base64 与媒体类型）
   */
  function encodeGif(frames, options) {
    var settings = options && typeof options === 'object' ? options : {};
    var timeoutMs = typeof settings.timeoutMs === 'number' ? settings.timeoutMs : DEFAULT_TIMEOUT_MS;
    pending += 1;
    var task = encoding.then(function () {
      return runEncode(normalizeFrames(frames), timeoutMs);
    });
    encoding = task.catch(function () {
      return undefined;
    });
    return task.finally(function () {
      pending -= 1;
    });
  }

  /**
   * 安装面板消息入口
   * @returns {void}
   */
  function installGifExport() {
    if (installed) {
      return;
    }
    installed = true;
    chrome.runtime.onMessage.addListener(function (message, _sender, sendResponse) {
      if (!message || message.yuna !== PANEL_ENCODE_GIF) {
        return false;
      }
      encodeGif(message.frames, message)
        .then(function (result) {
          sendResponse({ ok: true, base64: result.base64, mime: result.mime, byteLength: result.byteLength });
        })
        .catch(function (error) {
          sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) });
        });
      return true;
    });
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.gif = {
    OFFSCREEN_PAGE: OFFSCREEN_PAGE,
    ENCODE_GIF: ENCODE_GIF,
    PANEL_ENCODE_GIF: PANEL_ENCODE_GIF,
    GIF_MIME: GIF_MIME,
    encodeGif: encodeGif,
    installGifExport: installGifExport,
    pending: function () {
      return pending;
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
