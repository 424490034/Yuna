(function (global) {
  'use strict';

  /** 识别过滤条件 */
  var REQUEST_FILTER = {
    urls: ['http://*/*', 'https://*/*'],
    types: ['main_frame', 'sub_frame', 'xmlhttprequest', 'media', 'other'],
  };

  /** 同标签页最小识别间隔 */
  var TAB_INTERVAL_MS = 3000;

  /** 全局每分钟识别上限 */
  var GLOBAL_WINDOW_MS = 60000;

  /** 全局窗口内识别上限 */
  var GLOBAL_MAX_INSPECTIONS = 20;

  /** 最大并发识别数 */
  var MAX_CONCURRENT = 2;

  /** 去重有效期 */
  var DEDUP_TTL_MS = 10 * 60000;

  /** 请求头缓存有效期 */
  var HEADER_TTL_MS = 30000;

  /**
   * 计算字符串短哈希
   * @param {string} value 原始文本
   * @returns {string} 哈希
   */
  function shortHash(value) {
    var hash = 2166136261;
    for (var index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  /**
   * 读取响应头内容类型
   * @param {Array<object>} headers 响应头
   * @returns {string} 内容类型
   */
  function readContentType(headers) {
    if (!Array.isArray(headers)) {
      return '';
    }
    var matched = headers.find(function (header) {
      return header && String(header.name).toLowerCase() === 'content-type';
    });
    return matched && typeof matched.value === 'string' ? matched.value : '';
  }

  /**
   * 创建媒体流识别器
   * @param {object} options 依赖
   * @returns {object} 识别器
   */
  function createMediaDetector(options) {
    var api = options.api;
    var policy = options.policy;
    var active = 0;
    var queue = [];
    var lastByTab = new Map();
    var globalStamps = [];
    var submitted = new Map();
    var dismissed = new Map();
    var prompting = new Map();
    var inspecting = new Set();
    var requestHeaders = new Map();

    /**
     * 清理过期状态
     */
    function prune() {
      var now = Date.now();
      submitted.forEach(function (expiresAt, key) {
        if (expiresAt <= now) {
          submitted.delete(key);
        }
      });
      dismissed.forEach(function (expiresAt, key) {
        if (expiresAt <= now) {
          dismissed.delete(key);
        }
      });
      prompting.forEach(function (expiresAt, key) {
        if (expiresAt <= now) {
          prompting.delete(key);
        }
      });
      globalStamps = globalStamps.filter(function (item) {
        return now - item < GLOBAL_WINDOW_MS;
      });
      requestHeaders.forEach(function (entry, key) {
        if (now - entry.at > HEADER_TTL_MS) {
          requestHeaders.delete(key);
        }
      });
    }

    /**
     * 判断是否允许发起识别
     * @param {number} tabId 标签页标识
     * @param {string} key 去重键
     * @returns {boolean} 是否允许
     */
    function allowInspect(tabId, key) {
      prune();
      if (
        submitted.has(key) ||
        dismissed.has(key) ||
        prompting.has(key) ||
        inspecting.has(key)
      ) {
        return false;
      }
      if (globalStamps.length >= GLOBAL_MAX_INSPECTIONS) {
        return false;
      }
      var last = lastByTab.get(tabId) || 0;
      if (Date.now() - last < TAB_INTERVAL_MS) {
        return false;
      }
      lastByTab.set(tabId, Date.now());
      globalStamps.push(Date.now());
      return true;
    }

    /**
     * 加入识别队列
     * @param {object} task 任务
     */
    function enqueue(task) {
      queue.push(task);
      drain();
    }

    /**
     * 处理识别队列
     */
    function drain() {
      while (active < MAX_CONCURRENT && queue.length > 0) {
        var task = queue.shift();
        active += 1;
        inspect(task)
          .catch(function () {
            // 识别失败不影响浏览器正常加载
          })
          .finally(function () {
            active -= 1;
            drain();
          });
      }
    }

    /**
     * 读取清单文本
     * @param {string} url 清单地址
     * @returns {Promise<string|null>} 文本
     */
    async function fetchManifest(url) {
      var controller = new AbortController();
      var timer = setTimeout(function () {
        controller.abort();
      }, 8000);
      try {
        var response = await fetch(url, {
          credentials: 'include',
          cache: 'no-store',
          redirect: 'follow',
          signal: controller.signal,
        });
        if (!response.ok) {
          return null;
        }
        var text = await response.text();
        return text.length <= 2 * 1024 * 1024 ? text : null;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    }

    /**
     * 识别并请求确认媒体清单
     * @param {object} task 任务
     */
    async function inspect(task) {
      var key = task.key;
      inspecting.add(key);
      try {
        var text = await fetchManifest(task.url);
        if (!text) {
          return;
        }
        var parsed =
          task.stream === 'hls'
            ? policy.parseHlsPlaylist(text, task.url)
            : policy.parseDashManifest(text, task.url);
        if (!parsed) {
          return;
        }
        if (parsed.drm || parsed.encrypted) {
          options.setBadge('DRM');
          await options.rememberError(
            'media-protected',
            '检测到 DRM 或加密媒体流，未提交下载',
          );
          return;
        }
        if (parsed.dynamic) {
          await options.rememberError(
            'media-unsupported',
            '直播媒体清单暂不支持下载',
          );
          return;
        }
        var sourcePage = task.sourcePage || task.url;
        if (
          !options.confirmation ||
          typeof options.confirmation.request !== 'function'
        ) {
          dismissed.set(key, Date.now() + DEDUP_TTL_MS);
          options.setBadge('!');
          await options.rememberError(
            'confirmation-unavailable',
            '媒体下载确认窗口不可用，未创建下载任务',
          );
          return;
        }
        var media = {
          kind: task.stream,
          playlistType: parsed.playlistType,
          masterUrl: parsed.masterUrl,
          variantCount: parsed.variants ? parsed.variants.length : 0,
          drm: false,
          encrypted: false,
          sourcePage: sourcePage,
        };
        var target = global.YunaTakeover.normalizeTarget({
          url: parsed.mediaUrl,
          referrer: sourcePage,
          suggestedFilename: policy.buildFilename(sourcePage, task.stream),
          mime: '',
          origin: 'auto',
        });
        target.media = media;
        target.headers = task.headers;
        target.submitId = 'media:' + shortHash(key);
        prompting.set(key, Date.now() + DEDUP_TTL_MS);
        void Promise.resolve()
          .then(function () {
            return options.confirmation.request(target);
          })
          .then(function (decision) {
            prompting.delete(key);
            if (decision && decision.action === 'accepted') {
              options.setBadge('↓');
              submitted.set(key, Date.now() + DEDUP_TTL_MS);
              return;
            }
            dismissed.set(key, Date.now() + DEDUP_TTL_MS);
            if (
              !decision ||
              decision.action === 'unavailable' ||
              decision.action === 'unsupported'
            ) {
              return options.rememberError(
                'confirmation-unavailable',
                '无法弹出媒体下载确认窗口，未创建下载任务',
              );
            }
            return undefined;
          })
          .catch(function () {
            prompting.delete(key);
            dismissed.set(key, Date.now() + DEDUP_TTL_MS);
            return options.rememberError(
              'confirmation-unavailable',
              '媒体下载确认窗口异常关闭，未创建下载任务',
            );
          });
      } finally {
        inspecting.delete(key);
      }
    }

    /**
     * 缓存请求头
     * @param {object} details 请求详情
     */
    function cacheRequestHeaders(details) {
      if (!details || typeof details.requestId !== 'string') {
        return;
      }
      requestHeaders.set(details.requestId, {
        at: Date.now(),
        headers: policy.pickSafeRequestHeaders(details.requestHeaders),
      });
    }

    /**
     * 处理响应头
     * @param {object} details 响应详情
     */
    async function handleHeaders(details) {
      if (!details || details.statusCode >= 400 || typeof details.url !== 'string') {
        return;
      }
      var config = await options.readConfig();
      if (!config.token || config.mediaAutoDetect === false) {
        return;
      }
      var classified = policy.classifyMediaUrl(details.url);
      var contentType = readContentType(details.responseHeaders);
      var stream =
        classified && classified.stream
          ? classified.stream
          : policy.streamFromContentType(contentType);
      if (!stream || !classified || classified.kind !== 'manifest') {
        return;
      }
      var tabId = typeof details.tabId === 'number' ? details.tabId : -1;
      var key = policy.buildDedupKey(tabId, details.url);
      if (!allowInspect(tabId, key)) {
        return;
      }
      var cached = requestHeaders.get(details.requestId);
      var referrerHeader = cached && cached.headers ? cached.headers.referer : '';
      enqueue({
        url: details.url,
        stream: stream,
        key: key,
        headers: cached ? cached.headers : undefined,
        sourcePage: details.documentUrl || referrerHeader || details.initiator || '',
      });
    }

    /**
     * 注册 webRequest 监听
     * @returns {boolean} 是否注册成功
     */
    function register() {
      if (!api.webRequest || !api.webRequest.onHeadersReceived) {
        return false;
      }
      try {
        if (api.webRequest.onBeforeSendHeaders) {
          api.webRequest.onBeforeSendHeaders.addListener(
            cacheRequestHeaders,
            REQUEST_FILTER,
            ['requestHeaders'],
          );
        }
        api.webRequest.onHeadersReceived.addListener(
          function (details) {
            void handleHeaders(details);
          },
          REQUEST_FILTER,
          ['responseHeaders'],
        );
        return true;
      } catch {
        return false;
      }
    }

    return {
      register: register,
      classifyMediaUrl: policy.classifyMediaUrl,
      getQueueSize: function () {
        return queue.length + active;
      },
    };
  }

  global.YunaMediaDetector = { createMediaDetector: createMediaDetector };
})(globalThis);
