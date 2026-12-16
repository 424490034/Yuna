(function (global) {
  'use strict';

  /** 禁止用户覆盖的请求头 */
  var RESERVED_HEADERS =
    /^(host|connection|content-length|transfer-encoding|upgrade|proxy-connection|keep-alive|te|trailer|user-agent|referer|cookie|authorization)$/i;

  /** 可交给下载器的协议 */
  var SUBMITTABLE_PROTOCOLS = ['http:', 'https:', 'ftp:', 'magnet:'];

  /**
   * 计算字符串的 64 位 FNV-1a 摘要
   * @param {string} value 原始文本
   * @returns {string} 16 位十六进制摘要
   */
  function hashKey(value) {
    var hash = 0xcbf29ce484222325n;
    var prime = 0x100000001b3n;
    var mask = 0xffffffffffffffffn;
    for (var index = 0; index < value.length; index += 1) {
      hash ^= BigInt(value.charCodeAt(index));
      hash = (hash * prime) & mask;
    }
    return hash.toString(16).padStart(16, '0');
  }

  /**
   * 生成稳定的提交标识
   * 同一地址在浏览器重启后仍得到相同标识，主进程据此做持久幂等
   * @param {string} url 下载地址
   * @returns {string} 提交标识
   */
  function buildSubmitId(url) {
    var normalized = String(url || '').trim();
    try {
      var parsed = new URL(normalized);
      parsed.hash = '';
      normalized = parsed.toString();
    } catch {
      // 无法解析时直接使用原始文本
    }
    // 附带长度，进一步降低不同地址摘要碰撞的概率
    return 'url:' + hashKey(normalized) + ':' + normalized.length;
  }

  /**
   * 判断地址是否可交给下载器
   * 页面内生成的 blob/data/filesystem 地址只存在于浏览器上下文，
   * 下载器无法访问，必须保留浏览器原生下载
   * @param {string} url 下载地址
   * @returns {boolean} 是否可提交
   */
  function isSubmittableUrl(url) {
    if (typeof url !== 'string' || url.length === 0) {
      return false;
    }
    try {
      return SUBMITTABLE_PROTOCOLS.indexOf(new URL(url).protocol) >= 0;
    } catch {
      return false;
    }
  }

  /**
   * 解析额外请求头
   * @param {string} value 多行请求头
   * @returns {object|null} 请求头映射
   */
  function parseExtraHeaders(value) {
    var result = {};
    var names = {};
    var lines = String(value || '').split(/\r?\n/);
    for (var index = 0; index < lines.length; index += 1) {
      var line = lines[index];
      if (!line.trim()) {
        continue;
      }
      var colon = line.indexOf(':');
      var name = line.slice(0, colon).trim();
      var content = line.slice(colon + 1).trim();
      if (
        colon < 1 ||
        !/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(name) ||
        RESERVED_HEADERS.test(name) ||
        names[name.toLowerCase()] ||
        /[\r\n\0]/.test(content)
      ) {
        return null;
      }
      names[name.toLowerCase()] = true;
      result[name] = content;
    }
    return result;
  }

  /**
   * 创建默认确认选项
   * @param {object} target 接管目标
   * @returns {object} 默认选项
   */
  function defaultOptions(target) {
    return {
      filename: target.filenameFromUrl ? '' : target.suggestedFilename,
      userAgent: navigator.userAgent,
      referer: /^https?:\/\//i.test(target.pageUrl) ? target.pageUrl : '',
      cookie: '',
      authorization: '',
      extraHeaders: '',
      useBrowserCookies: true,
    };
  }

  /**
   * 创建统一下载交接服务
   * @param {object} options 依赖
   * @returns {object} 交接服务
   */
  function createHandoffService(options) {
    var submitService = options.submitService;
    var getTakeoverConfig = options.getTakeoverConfig;
    var fallbackUrls = new Map();

    /** 标记浏览器回退地址，避免被再次接管 */
    function markFallback(url) {
      fallbackUrls.set(url, Date.now() + 10000);
    }

    /** 判断是否为浏览器回退地址 */
    function isFallback(url) {
      var expiresAt = fallbackUrls.get(url);
      if (!expiresAt) {
        return false;
      }
      if (expiresAt <= Date.now()) {
        fallbackUrls.delete(url);
        return false;
      }
      return true;
    }

    /**
     * 构建提交载荷
     * @param {object} target 接管目标
     * @param {object} taskOptions 任务选项
     * @param {Array<object>} cookies Cookie 列表
     * @returns {object} 提交载荷
     */
    function buildPayload(target, taskOptions, cookies) {
      var extraHeaders =
        parseExtraHeaders(taskOptions.extraHeaders) || {};
      if (target.headers && typeof target.headers === 'object') {
        var headerNames = {};
        Object.keys(extraHeaders).forEach(function (name) {
          headerNames[name.toLowerCase()] = true;
        });
        Object.keys(target.headers).forEach(function (name) {
          var lowerName = name.toLowerCase();
          if (
            RESERVED_HEADERS.test(name) ||
            headerNames[lowerName]
          ) {
            return;
          }
          var value = target.headers[name];
          if (
            typeof value === 'string' &&
            value.length > 0 &&
            value.length <= 1024 &&
            !/[\r\n]/.test(value)
          ) {
            extraHeaders[name] = value;
            headerNames[lowerName] = true;
          }
        });
      }
      var userAgent = taskOptions.userAgent || navigator.userAgent;
      // info about:/blob: 等页面地址不能作为 referrer，避免主程序按协议拒单
      var referer =
        taskOptions.referer ||
        (/^https?:\/\//i.test(target.pageUrl) ? target.pageUrl : '');
      if (userAgent) {
        extraHeaders['User-Agent'] = userAgent;
      }
      if (referer) {
        extraHeaders.Referer = referer;
      }
      if (taskOptions.cookie) {
        extraHeaders.Cookie = taskOptions.cookie;
      }
      if (taskOptions.authorization) {
        extraHeaders.Authorization = taskOptions.authorization;
      }
      var useCookies =
        taskOptions.useBrowserCookies && !taskOptions.cookie;
      var payload = {
        url: target.url,
        filename: taskOptions.filename
          ? global.YunaTakeover.sanitizeFilename(
              taskOptions.filename,
              'download',
            )
          : target.filenameFromUrl
            ? ''
            : target.suggestedFilename,
        referrer: referer,
        userAgent: userAgent,
        cookies: useCookies ? cookies : [],
        headers: extraHeaders,
        submitId: target.submitId || buildSubmitId(target.url),
      };
      if (target.media) {
        payload.media = target.media;
      }
      return payload;
    }

    /**
     * 提交下载到软件
     * @param {object} target 接管目标
     * @param {object} taskOptions 任务选项
     * @returns {Promise<object>} 提交结果
     */
    async function submitTarget(target, taskOptions) {
      if (!isSubmittableUrl(target.url)) {
        return { kind: 'skipped', reason: 'unsupported-protocol' };
      }
      var cookies = [];
      if (taskOptions.useBrowserCookies && !taskOptions.cookie) {
        cookies = await submitService.readCookies(target.url);
      }
      var payload = buildPayload(target, taskOptions, cookies);
      var result = await submitService.submitPayload(payload);
      if (result.ok) {
        return { kind: 'accepted', taskId: result.taskId };
      }
      if (result.unknown) {
        return { kind: 'unknown', reason: result.reason };
      }
      return {
        kind: 'failed',
        reason: result.reason || 'submit-failed',
        message: result.message || '提交失败',
      };
    }

    /**
     * 判断是否敏感站点
     * @param {object} target 接管目标
     * @returns {boolean} 是否敏感
     */
    function isSensitiveTarget(target) {
      return global.YunaTakeover.isSensitiveDomain(
        global.YunaTakeover.hostOf(target.url),
      );
    }

    /**
     * 自动接管：先取消浏览器下载，再提交软件
     * @param {object} target 接管目标
     * @param {object} actions 取消与回退动作
     * @returns {Promise<object>} 交接结果
     */
    async function runAutomatic(target, actions) {
      var config = await getTakeoverConfig();
      var taskOptions = defaultOptions(target);
      if (isSensitiveTarget(target) && config.downloadMode !== 'confirm') {
        return { kind: 'skipped', reason: 'sensitive-domain' };
      }
      // info 不可提交协议必须在取消原生下载之前放行，避免接管失败还丢掉浏览器下载
      if (!isSubmittableUrl(target.url)) {
        return { kind: 'skipped', reason: 'unsupported-protocol' };
      }
      try {
        await actions.cancelNative();
      } catch (error) {
        return {
          kind: 'failed',
          reason: 'cancel-failed',
          message: error instanceof Error ? error.message : String(error),
        };
      }
      var result = await submitTarget(target, taskOptions);
      if (result.kind === 'failed' && actions.fallbackToBrowser) {
        try {
          markFallback(target.url);
          await actions.fallbackToBrowser();
          return { kind: 'browser', reason: result.reason };
        } catch (error) {
          return {
            kind: 'unknown',
            reason: 'fallback-unknown',
            message: error instanceof Error ? error.message : String(error),
          };
        }
      }
      return result;
    }

    return {
      defaultOptions: defaultOptions,
      parseExtraHeaders: parseExtraHeaders,
      isSubmittableUrl: isSubmittableUrl,
      submitTarget: submitTarget,
      isSensitiveTarget: isSensitiveTarget,
      runAutomatic: runAutomatic,
      markFallback: markFallback,
      isFallback: isFallback,
    };
  }

  global.YunaInterceptionHandoff = {
    parseExtraHeaders: parseExtraHeaders,
    defaultOptions: defaultOptions,
    isSubmittableUrl: isSubmittableUrl,
    buildSubmitId: buildSubmitId,
    createHandoffService: createHandoffService,
  };
})(globalThis);
