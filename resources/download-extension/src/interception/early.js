(function (global) {
  'use strict';

  /** 预检预算 */
  var PREFLIGHT_MS = 1500;

  /** 早期取消标记保留时间 */
  var SUPPRESS_TTL_MS = 5000;

  /** 二进制文档类型 */
  var BINARY_TYPES = [
    'application/octet-stream',
    'application/x-gzip',
    'application/gzip',
    'application/zip',
    'application/x-zip-compressed',
    'application/x-tar',
    'application/x-7z-compressed',
    'application/x-rar-compressed',
    'application/x-msdownload',
    'application/vnd.android.package-archive',
    'application/iso-image',
    'application/x-iso9660-image',
  ];

  /** 读取响应头 */
  function header(details, name) {
    var headers = details.responseHeaders || [];
    for (var index = 0; index < headers.length; index += 1) {
      if (String(headers[index].name).toLowerCase() === name) {
        return String(headers[index].value || '');
      }
    }
    return '';
  }

  /** 解析 Content-Disposition 文件名 */
  function dispositionFilename(value) {
    var extended = /filename\*\s*=\s*([^;]+)/i.exec(value);
    if (extended) {
      var parts = extended[1].split("''");
      try {
        return decodeURIComponent(parts.length > 1 ? parts[1] : parts[0]);
      } catch {
        return '';
      }
    }
    var plain = /filename\s*=\s*("([^"]*)"|[^;]+)/i.exec(value);
    if (!plain) {
      return '';
    }
    return (plain[2] || plain[1] || '').trim();
  }

  /** 判断候选请求 */
  function isCandidate(details) {
    if (details.tabId < 0) {
      return false;
    }
    if (
      details.method !== 'GET' ||
      details.statusCode < 200 ||
      details.statusCode >= 300
    ) {
      return false;
    }
    if (
      ['main_frame', 'sub_frame', 'object'].indexOf(details.type) < 0
    ) {
      return false;
    }
    if (
      [details.originUrl, details.documentUrl].some(function (url) {
        return typeof url === 'string' && url.indexOf('moz-extension://') === 0;
      })
    ) {
      return false;
    }
    var disposition = header(details, 'content-disposition')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (disposition === 'attachment') {
      return true;
    }
    if (disposition === 'inline' || details.type === 'sub_frame') {
      return false;
    }
    var contentType = header(details, 'content-type')
      .split(';')[0]
      .trim()
      .toLowerCase();
    return BINARY_TYPES.indexOf(contentType) >= 0;
  }

  /**
   * 预检请求
   * @param {object} details 请求详情
   * @param {object} deps 依赖
   * @returns {Promise<object|null>} 预检结果
   */
  async function prepare(details, deps) {
    var config = await deps.getTakeoverConfig();
    if (!config.enabled) {
      return null;
    }
    var current = await deps.readConfig();
    if (!current.token) {
      return null;
    }
    // info 浏览器已处理过的地址直接放行，避免恢复会话后再次取消并重复提交
    if (
      typeof deps.isBrowserHandled === 'function' &&
      (await deps.isBrowserHandled(details.url))
    ) {
      return null;
    }
    var target = global.YunaTakeover.normalizeTarget({
      url: details.url,
      referrer: details.originUrl || details.documentUrl,
      suggestedFilename: dispositionFilename(
        header(details, 'content-disposition'),
      ),
      mime: header(details, 'content-type'),
      sizeBytes: Number(header(details, 'content-length')) || null,
      origin: 'auto',
    });
    if (
      config.downloadMode !== 'confirm' &&
      deps.handoff.isSensitiveTarget(target)
    ) {
      return null;
    }
    if (
      global.YunaTakeover.decideTakeover(config, target) !== 'motrix'
    ) {
      return null;
    }
    return { config: config, target: target };
  }

  /**
   * 在限定时间内完成预检
   * @param {Promise<object|null>} operation 预检
   * @returns {Promise<object|null>} 预检结果
   */
  function beforeDeadline(operation) {
    var timer;
    return Promise.race([
      operation,
      new Promise(function (resolve) {
        timer = setTimeout(function () {
          resolve(null);
        }, PREFLIGHT_MS);
      }),
    ]).finally(function () {
      clearTimeout(timer);
    });
  }

  /**
   * 注册 Firefox 早期接管
   * @param {object} deps 依赖
   * @returns {boolean} 是否已注册
   */
  function registerEarlyTakeover(deps) {
    var api = deps.api;
    if (
      !api.webRequest ||
      !api.webRequest.onHeadersReceived ||
      !deps.isFirefox
    ) {
      return false;
    }
    var suppressed = new Map();

    /**
     * 判断 URL 是否已被早期取消
     * @param {string} url 下载地址
     * @returns {boolean} 是否已取消
     */
    function isEarlyCancelled(url) {
      var expiresAt = suppressed.get(url);
      if (!expiresAt) {
        return false;
      }
      if (expiresAt <= Date.now()) {
        suppressed.delete(url);
        return false;
      }
      return true;
    }

    /**
     * 取消后交付
     * @param {object} prepared 预检结果
     */
    async function deliver(prepared) {
      var target = Object.assign({}, prepared.target, {
        nativeDownloadCancelled: true,
      });
      var fallback = function () {
        return api.downloads.download({ url: target.url });
      };
      if (prepared.config.downloadMode === 'confirm') {
        await deps.confirmation.request(target);
        return;
      }
      await deps.handoff.runAutomatic(target, {
        cancelNative: async function () {},
        fallbackToBrowser: fallback,
      });
    }

    api.webRequest.onHeadersReceived.addListener(
      function (details) {
        if (!isCandidate(details)) {
          return {};
        }
        return beforeDeadline(prepare(details, deps))
          .then(function (prepared) {
            if (!prepared) {
              return {};
            }
            suppressed.set(details.url, Date.now() + SUPPRESS_TTL_MS);
            setTimeout(function () {
              void deliver(prepared);
            }, 0);
            return { cancel: true };
          })
          .catch(function () {
            return {};
          });
      },
      {
        urls: ['http://*/*', 'https://*/*'],
        types: ['main_frame', 'sub_frame', 'object'],
      },
      ['blocking', 'responseHeaders'],
    );
    return { isEarlyCancelled: isEarlyCancelled };
  }

  global.YunaInterceptionEarly = {
    register: registerEarlyTakeover,
  };
})(globalThis);
