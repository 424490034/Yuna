(function (global) {
  'use strict';

  /** 默认接管配置 */
  var DEFAULT_TAKEOVER = {
    enabled: false,
    downloadMode: 'direct',
    consentAckVersion: 0,
    defaultAction: 'motrix',
    unknownSizeAction: 'chrome',
    rules: [],
  };

  /** 敏感域名后缀 */
  var SENSITIVE_SUFFIXES = [
    'gov',
    'mil',
    'gov.uk',
    'gov.cn',
    'bank',
    'paypal.com',
    'nhs.uk',
  ];

  /** 1 MiB */
  var MIB = 1024 * 1024;

  /** 不安全文件名字符 */
  var UNSAFE_FILENAME_CHARS = /[<>:"/\\|?*]/g;

  /** 双向控制字符 */
  var BIDI_FILENAME_CONTROLS = /[\u202a-\u202e\u2066-\u2069]/g;

  /**
   * 替换控制字符
   * @param {string} value 原始文本
   * @returns {string} 安全文本
   */
  function replaceControlCharacters(value) {
    return Array.from(value)
      .map(function (character) {
        var code = character.charCodeAt(0);
        return code < 0x20 || code === 0x7f ? '_' : character;
      })
      .join('');
  }

  /** Windows 设备名 */
  var WINDOWS_DEVICE_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

  /** 浏览器临时 GUID 文件名 */
  var GUID_FILENAME =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  /** 读取布尔值 */
  function readBoolean(value, fallback) {
    return typeof value === 'boolean' ? value : fallback;
  }

  /** 判断规则 */
  function isRule(value) {
    if (!value || typeof value !== 'object') {
      return false;
    }
    return (
      typeof value.id === 'string' &&
      value.match &&
      typeof value.match === 'object' &&
      (value.action === 'motrix' ||
        value.action === 'chrome' ||
        value.action === 'ask')
    );
  }

  /**
   * 归一化接管配置
   * @param {object} raw 原始配置
   * @returns {object} 接管配置
   */
  function normalizeConfig(raw) {
    if (!raw || typeof raw !== 'object') {
      return Object.assign({}, DEFAULT_TAKEOVER);
    }
    var legacyEnabled =
      typeof raw.autoIntercept === 'boolean' ? raw.autoIntercept : false;
    return {
      enabled: readBoolean(raw.enabled, legacyEnabled),
      downloadMode: raw.downloadMode === 'confirm' ? 'confirm' : 'direct',
      consentAckVersion:
        typeof raw.consentAckVersion === 'number' &&
        raw.consentAckVersion >= 0
          ? raw.consentAckVersion
          : 0,
      defaultAction:
        raw.defaultAction === 'chrome' ? 'chrome' : 'motrix',
      unknownSizeAction:
        raw.unknownSizeAction === 'motrix' ? 'motrix' : 'chrome',
      rules: Array.isArray(raw.rules) ? raw.rules.filter(isRule) : [],
    };
  }

  /** 读取主机名 */
  function hostOf(url) {
    try {
      return new URL(url).hostname.toLowerCase();
    } catch {
      return '';
    }
  }

  /** 后缀匹配主机名 */
  function hostSuffixMatch(host, entry) {
    var normalizedHost = String(host || '').toLowerCase();
    var normalizedEntry = String(entry || '')
      .replace(/^\.+/, '')
      .toLowerCase();
    if (!normalizedEntry) {
      return false;
    }
    return (
      normalizedHost === normalizedEntry ||
      normalizedHost.slice(-normalizedEntry.length - 1) ===
        '.' + normalizedEntry
    );
  }

  /** 判断敏感域名 */
  function isSensitiveDomain(host) {
    var normalized = String(host || '').toLowerCase();
    return SENSITIVE_SUFFIXES.some(function (suffix) {
      return hostSuffixMatch(normalized, suffix);
    });
  }

  /** 判断磁力链接 */
  function isMagnetUrl(url) {
    return typeof url === 'string' && url.indexOf('magnet:?') === 0;
  }

  /** 截断且不拆分代理对 */
  function truncateWithoutSplittingSurrogate(value, max) {
    if (value.length <= max) {
      return value;
    }
    var result = value.slice(0, max);
    var last = result.charCodeAt(result.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) {
      result = result.slice(0, -1);
    }
    return result;
  }

  /**
   * 清理文件名
   * @param {string} value 原始文件名
   * @param {string} fallback 回退名
   * @returns {string} 安全文件名
   */
  function sanitizeFilename(value, fallback) {
    var safeFallback = replaceControlCharacters(
      String(fallback || 'download'),
    )
      .normalize('NFC')
      .replace(BIDI_FILENAME_CONTROLS, '')
      .replace(UNSAFE_FILENAME_CHARS, '_')
      .trim()
      .replace(/[. ]+$/g, '') || 'download';
    var safe = replaceControlCharacters(String(value || ''))
      .normalize('NFC')
      .replace(BIDI_FILENAME_CONTROLS, '')
      .replace(UNSAFE_FILENAME_CHARS, '_')
      .trim()
      .replace(/[. ]+$/g, '');
    if (safe === '' || safe === '.' || safe === '..') {
      safe = safeFallback;
    }
    if (WINDOWS_DEVICE_NAME.test(safe)) {
      safe = '_' + safe;
    }
    safe = truncateWithoutSplittingSurrogate(safe, 255)
      .trim()
      .replace(/[. ]+$/g, '');
    return safe || safeFallback;
  }

  /** 从路径读取文件名 */
  function filenameFromPath(value) {
    var leaf = String(value || '').split(/[/\\]/).pop() || '';
    leaf = leaf.trim();
    return leaf === '.' || leaf === '..' ? '' : leaf;
  }

  /** 从 URL 读取文件名 */
  function filenameFromUrl(value) {
    try {
      var leaf =
        new URL(value).pathname.split('/').filter(Boolean).pop() || '';
      try {
        return decodeURIComponent(leaf);
      } catch {
        return leaf;
      }
    } catch {
      return '';
    }
  }

  /**
   * 归一化待接管下载
   * @param {object} raw 原始信息
   * @returns {object} 接管目标
   */
  function normalizeTarget(raw) {
    var url =
      typeof raw.finalUrl === 'string' && raw.finalUrl
        ? raw.finalUrl
        : raw.url;
    var pageUrl =
      typeof raw.referrer === 'string' && raw.referrer ? raw.referrer : url;
    var browserName = filenameFromPath(raw.suggestedFilename || '');
    if (GUID_FILENAME.test(browserName)) {
      browserName = '';
    }
    var suggestedFilename = sanitizeFilename(
      browserName || filenameFromUrl(url),
      'download',
    );
    var pageTitle = String(raw.tabTitle || suggestedFilename).slice(0, 500);
    var sizeBytes =
      typeof raw.sizeBytes === 'number' && raw.sizeBytes > 0
        ? raw.sizeBytes
        : null;
    return {
      url: url,
      pageUrl: pageUrl,
      pageTitle: pageTitle,
      suggestedFilename: suggestedFilename,
      filenameFromUrl: browserName.length === 0,
      mime: typeof raw.mime === 'string' ? raw.mime : '',
      sizeBytes: sizeBytes,
      siteHint: hostOf(pageUrl),
      origin: raw.origin === 'context-menu' ? 'context-menu' : 'auto',
      nativeDownloadCancelled: Boolean(raw.nativeDownloadCancelled),
    };
  }

  /** 匹配单条规则 */
  function ruleMatches(rule, target) {
    var match = rule.match || {};
    if (Array.isArray(match.domains) && match.domains.length > 0) {
      var host = hostOf(target.url);
      var pageHost = hostOf(target.pageUrl);
      var matched = match.domains.some(function (domain) {
        return (
          hostSuffixMatch(host, domain) ||
          (rule.action === 'chrome' && hostSuffixMatch(pageHost, domain))
        );
      });
      if (!matched) {
        return false;
      }
    }
    if (typeof match.minSizeMB === 'number') {
      if (target.sizeBytes === null) {
        return false;
      }
      if (target.sizeBytes >= match.minSizeMB * MIB) {
        return false;
      }
    }
    if (Array.isArray(match.mimePatterns) && match.mimePatterns.length > 0) {
      var matchedMime = match.mimePatterns.some(function (pattern) {
        return target.mime.indexOf(pattern) >= 0;
      });
      if (!matchedMime) {
        return false;
      }
    }
    return true;
  }

  /** 网页 MIME 类型 */
  var WEBPAGE_MIME_TYPES = ['text/html', 'application/xhtml+xml'];

  /** 网页文件扩展名 */
  var WEBPAGE_EXTENSIONS = [
    '.html',
    '.htm',
    '.xhtml',
    '.php',
    '.asp',
    '.aspx',
    '.jsp',
    '.cgi',
  ];

  /**
   * 判断目标是否疑似网页
   * @param {object} target 接管目标
   * @returns {boolean} 是否疑似网页
   */
  function isWebPageTarget(target) {
    var mime = String(target.mime || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (mime && WEBPAGE_MIME_TYPES.indexOf(mime) >= 0) {
      return true;
    }
    var name = String(target.suggestedFilename || '').toLowerCase();
    if (!name) {
      return false;
    }
    return WEBPAGE_EXTENSIONS.some(function (extension) {
      return name.slice(-extension.length) === extension;
    });
  }

  /**
   * 判断目标是否可判定为文件下载
   * 明确非网页 MIME 或带合法文件扩展名时视为文件
   * @param {object} target 接管目标
   * @returns {boolean} 是否可判定为文件
   */
  function isLikelyFileTarget(target) {
    var mime = String(target.mime || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (mime) {
      return WEBPAGE_MIME_TYPES.indexOf(mime) < 0;
    }
    var name = String(target.suggestedFilename || '').toLowerCase();
    if (!name || isWebPageTarget(target)) {
      return false;
    }
    var lastDot = name.lastIndexOf('.');
    return lastDot > 0 && lastDot < name.length - 1;
  }

  /**
   * 判断接管去向
   * @param {object} config 接管配置
   * @param {object} target 接管目标
   * @returns {'motrix'|'chrome'} 去向
   */
  function decideTakeover(config, target) {
    if (target.origin === 'context-menu') {
      return 'motrix';
    }
    if (!config.enabled) {
      return 'chrome';
    }
    for (var index = 0; index < config.rules.length; index += 1) {
      var rule = config.rules[index];
      if (ruleMatches(rule, target)) {
        return rule.action === 'motrix' ? 'motrix' : 'chrome';
      }
    }
    if (target.sizeBytes === null) {
      // 无法得知文件大小时：能判定为文件按默认策略接管，疑似网页才放行
      return isLikelyFileTarget(target)
        ? config.defaultAction
        : config.unknownSizeAction || 'chrome';
    }
    return config.defaultAction;
  }

  /** 取下载地址 */
  function pickDownloadUrl(item) {
    return item.finalUrl && item.finalUrl.length > 0
      ? item.finalUrl
      : item.url;
  }

  /** 启动时间容差，避免把刚创建的下载误判为恢复项 */
  var RESTORE_TOLERANCE_MS = 1000;

  /**
   * 判断下载项是否为浏览器重启恢复的旧项
   * @param {object} item 下载项
   * @param {number} bootTime 扩展本轮启动时间
   * @returns {boolean} 是否为旧项
   */
  function isRestoredDownload(item, bootTime) {
    if (!bootTime || !item || typeof item.startTime !== 'string') {
      return false;
    }
    var startedAt = Date.parse(item.startTime);
    return (
      Number.isFinite(startedAt) &&
      startedAt < bootTime - RESTORE_TOLERANCE_MS
    );
  }

  /**
   * 判断下载是否可接管
   * @param {object} item 浏览器下载项
   * @param {string} selfExtensionId 当前扩展标识
   * @returns {boolean} 是否可接管
   */
  function isEligibleDownload(item, selfExtensionId) {
    if (item.byExtensionId === selfExtensionId) {
      return false;
    }
    var url = pickDownloadUrl(item);
    return (
      typeof url === 'string' &&
      (url.indexOf('http://') === 0 || url.indexOf('https://') === 0)
    );
  }

  /**
   * 计算规则中的最小大小与域名排除
   * @param {object} config 接管配置
   * @returns {{minSizeMB:number, denylist:string[]}} 设置值
   */
  function readRuleSettings(config) {
    var minSizeMB = 0;
    var denylist = [];
    config.rules.forEach(function (rule) {
      if (
        rule.id === 'min-size' &&
        typeof rule.match.minSizeMB === 'number'
      ) {
        minSizeMB = rule.match.minSizeMB;
      }
      if (rule.id === 'denylist' && Array.isArray(rule.match.domains)) {
        denylist = rule.match.domains.slice();
      }
    });
    return { minSizeMB: minSizeMB, denylist: denylist };
  }

  /**
   * 根据设置生成规则
   * @param {number} minSizeMB 最小大小
   * @param {string[]} denylist 排除域名
   * @returns {object[]} 规则列表
   */
  function buildRules(minSizeMB, denylist) {
    var rules = [];
    if (typeof minSizeMB === 'number' && minSizeMB > 0) {
      rules.push({
        id: 'min-size',
        match: { minSizeMB: minSizeMB },
        action: 'chrome',
      });
    }
    if (Array.isArray(denylist) && denylist.length > 0) {
      rules.push({
        id: 'denylist',
        match: { domains: denylist },
        action: 'chrome',
      });
    }
    return rules;
  }

  global.YunaTakeover = {
    DEFAULT_TAKEOVER: DEFAULT_TAKEOVER,
    MIB: MIB,
    normalizeConfig: normalizeConfig,
    hostOf: hostOf,
    hostSuffixMatch: hostSuffixMatch,
    isSensitiveDomain: isSensitiveDomain,
    isMagnetUrl: isMagnetUrl,
    sanitizeFilename: sanitizeFilename,
    normalizeTarget: normalizeTarget,
    isWebPageTarget: isWebPageTarget,
    isLikelyFileTarget: isLikelyFileTarget,
    decideTakeover: decideTakeover,
    pickDownloadUrl: pickDownloadUrl,
    isRestoredDownload: isRestoredDownload,
    isEligibleDownload: isEligibleDownload,
    readRuleSettings: readRuleSettings,
    buildRules: buildRules,
  };
})(globalThis);
