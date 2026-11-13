(function (global) {
  'use strict';

  /** 清单后缀映射 */
  var MANIFEST_SUFFIXES = { hls: '.m3u8', dash: '.mpd' };

  /** 分片后缀 */
  var SEGMENT_SUFFIXES = ['.ts', '.m4s', '.m4v', '.aac', '.vtt', '.key'];

  /** 允许透传的请求头 */
  var SAFE_HEADERS = ['accept', 'accept-language', 'origin', 'range', 'referer'];

  /** DRM 关键字 */
  var DRM_KEYWORDS = ['widevine', 'playready', 'fairplay', 'streamingkeydelivery', 'skd://'];

  /**
   * 读取小写路径
   * @param {string} url 原始地址
   * @returns {string} 路径
   */
  function readPath(url) {
    try {
      return new URL(url).pathname.toLowerCase();
    } catch {
      return '';
    }
  }

  /**
   * 判断地址是否为媒体清单或分片
   * @param {string} url 原始地址
   * @returns {{kind: string, stream?: string}|null} 分类结果
   */
  function classifyMediaUrl(url) {
    var path = readPath(url);
    if (path.slice(-MANIFEST_SUFFIXES.hls.length) === MANIFEST_SUFFIXES.hls) {
      return { kind: 'manifest', stream: 'hls' };
    }
    if (path.slice(-MANIFEST_SUFFIXES.dash.length) === MANIFEST_SUFFIXES.dash) {
      return { kind: 'manifest', stream: 'dash' };
    }
    var matched = SEGMENT_SUFFIXES.some(function (suffix) {
      return path.slice(-suffix.length) === suffix;
    });
    return matched ? { kind: 'segment' } : null;
  }

  /**
   * 判断响应类型是否为媒体清单
   * @param {string} contentType 内容类型
   * @returns {string|null} 媒体类型
   */
  function streamFromContentType(contentType) {
    var value = String(contentType || '').toLowerCase();
    if (value.indexOf('mpegurl') >= 0) {
      return 'hls';
    }
    return value.indexOf('dash+xml') >= 0 ? 'dash' : null;
  }

  /**
   * 判断是否包含关键词
   * @param {string} text 文本
   * @param {Array<string>} keywords 关键词
   * @returns {boolean} 是否包含
   */
  function containsAny(text, keywords) {
    var value = String(text || '').toLowerCase();
    return keywords.some(function (keyword) {
      return value.indexOf(keyword) >= 0;
    });
  }

  /**
   * 解析 HLS 清单
   * @param {string} text 清单内容
   * @param {string} baseUrl 清单地址
   * @returns {object|null} 解析结果
   */
  function parseHlsPlaylist(text, baseUrl) {
    if (typeof text !== 'string' || text.indexOf('#EXTM3U') < 0) {
      return null;
    }
    var lines = text.split(/\r?\n/);
    var variants = [];
    var encrypted = false;
    var drm = false;
    var hasSegments = false;
    for (var index = 0; index < lines.length; index += 1) {
      var line = lines[index].trim();
      if (!line) {
        continue;
      }
      if (line.indexOf('#EXT-X-STREAM-INF:') === 0) {
        var bandwidth = /BANDWIDTH=(\d+)/i.exec(line);
        var resolution = /RESOLUTION=(\d+)x(\d+)/i.exec(line);
        var next = index + 1;
        while (next < lines.length && (!lines[next].trim() || lines[next].trim().charAt(0) === '#')) {
          next += 1;
        }
        if (next < lines.length) {
          try {
            variants.push({
              url: new URL(lines[next].trim(), baseUrl).toString(),
              bandwidth: bandwidth ? Number(bandwidth[1]) : 0,
              area: resolution ? Number(resolution[1]) * Number(resolution[2]) : 0,
            });
          } catch {
            // 忽略无法解析的相对地址
          }
        }
        continue;
      }
      if (line.indexOf('#EXTINF:') === 0) {
        hasSegments = true;
      }
      if (
        line.indexOf('#EXT-X-KEY:') === 0 ||
        line.indexOf('#EXT-X-SESSION-KEY:') === 0
      ) {
        var method = /METHOD=([^,]+)/i.exec(line);
        var methodValue = method ? method[1].trim().toUpperCase() : '';
        if (methodValue && methodValue !== 'NONE') {
          encrypted = true;
          if (containsAny(line, DRM_KEYWORDS)) {
            drm = true;
          }
        }
      }
      if (line.indexOf('#EXT-X-FAXS-CM') === 0) {
        drm = true;
      }
    }
    if (variants.length === 0 && !hasSegments) {
      return null;
    }
    var selected = variants.slice().sort(function (left, right) {
      return right.bandwidth - left.bandwidth || right.area - left.area;
    })[0];
    var selectedUrl = selected ? selected.url : baseUrl;
    if (selected && readPath(selected.url).slice(-5) !== '.m3u8') {
      selectedUrl = baseUrl;
    }
    return {
      playlistType: variants.length > 0 ? 'master' : 'media',
      variants: variants,
      mediaUrl: selectedUrl,
      masterUrl: variants.length > 0 ? baseUrl : undefined,
      encrypted: encrypted,
      drm: drm,
    };
  }

  /**
   * 解析 DASH 清单
   * @param {string} text 清单内容
   * @param {string} baseUrl 清单地址
   * @returns {object|null} 解析结果
   */
  function parseDashManifest(text, baseUrl) {
    if (typeof text !== 'string' || !/<MPD[\s>]/i.test(text)) {
      return null;
    }
    var drm = /<ContentProtection[\s>]/i.test(text) || containsAny(text, DRM_KEYWORDS);
    var representations = text.match(/<Representation[\s>]/gi);
    var dynamic = /<MPD[^>]*type\s*=\s*["']dynamic["']/i.test(text);
    return {
      playlistType: 'master',
      variants: representations ? representations.length : 0,
      mediaUrl: baseUrl,
      masterUrl: baseUrl,
      encrypted: drm,
      drm: drm,
      dynamic: dynamic,
    };
  }

  /**
   * 根据来源页面生成建议文件名
   * @param {string} sourcePage 来源页面
   * @param {string} stream 媒体类型
   * @returns {string} 文件名
   */
  function buildFilename(sourcePage, stream) {
    var name = '';
    try {
      var path = new URL(sourcePage).pathname;
      var segment = path.split('/').filter(Boolean).pop() || '';
      name = decodeURIComponent(segment).replace(/\.[^.]+$/, '');
    } catch {
      name = '';
    }
    name = name
      .replace(/[^\w\-. ]+/g, '_')
      .replace(/^[.\s]+|[.\s]+$/g, '')
      .slice(0, 80);
    if (!name) {
      name = 'media';
    }
    return name + MANIFEST_SUFFIXES[stream];
  }

  /**
   * 过滤安全请求头
   * @param {Array<object>} headers 原始请求头
   * @returns {object|undefined} 安全请求头
   */
  function pickSafeRequestHeaders(headers) {
    if (!Array.isArray(headers)) {
      return undefined;
    }
    var result = {};
    headers.forEach(function (header) {
      if (!header || typeof header.name !== 'string') {
        return;
      }
      var name = header.name.toLowerCase();
      if (SAFE_HEADERS.indexOf(name) < 0 || typeof header.value !== 'string') {
        return;
      }
      var value = header.value;
      if (!value || value.length > 1024 || /[\r\n]/.test(value)) {
        return;
      }
      if (!Object.prototype.hasOwnProperty.call(result, name)) {
        result[name] = value;
      }
    });
    return Object.keys(result).length > 0 ? result : undefined;
  }

  /**
   * 构建去重键
   * @param {number} tabId 标签页标识
   * @param {string} url 清单地址
   * @returns {string} 去重键
   */
  function buildDedupKey(tabId, url) {
    try {
      var parsed = new URL(url);
      parsed.hash = '';
      return String(tabId) + '|' + parsed.toString();
    } catch {
      return String(tabId) + '|' + String(url || '');
    }
  }

  global.YunaMediaPolicy = {
    classifyMediaUrl: classifyMediaUrl,
    streamFromContentType: streamFromContentType,
    parseHlsPlaylist: parseHlsPlaylist,
    parseDashManifest: parseDashManifest,
    buildFilename: buildFilename,
    pickSafeRequestHeaders: pickSafeRequestHeaders,
    buildDedupKey: buildDedupKey,
    manifestSuffixes: MANIFEST_SUFFIXES,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = global.YunaMediaPolicy;
  }
})(globalThis);
