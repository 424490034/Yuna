(function (global) {
  'use strict';

  var constants = global.YunaBridgeConstants || {};
  var ALLOWED_SCHEMES = constants.schemes || ['http:', 'https:', 'ftp:', 'magnet:'];
  var PRIVATE_SUFFIXES = ['.local', '.localhost', '.internal', '.lan', '.home'];
  var CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  var CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{8}$/;
  var IPV4_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

  /**
   * 判断协议是否允许
   * @param {string} url 原始地址
   * @returns {boolean} 是否允许
   */
  function isAllowedScheme(url) {
    try {
      return ALLOWED_SCHEMES.indexOf(new URL(url).protocol) >= 0;
    } catch {
      return false;
    }
  }

  /**
   * 判断 IPv4 是否私网
   * @param {string} host 主机名
   * @returns {boolean} 是否私网
   */
  function isPrivateIpv4(host) {
    var matched = IPV4_PATTERN.exec(host);
    if (!matched) {
      return false;
    }
    var parts = matched.slice(1).map(function (item) {
      return Number(item);
    });
    if (parts.some(function (item) { return item > 255; })) {
      return true;
    }
    var first = parts[0];
    var second = parts[1];
    return (
      first === 0 ||
      first === 10 ||
      first === 127 ||
      (first === 169 && second === 254) ||
      (first === 172 && second >= 16 && second <= 31) ||
      (first === 192 && second === 168) ||
      (first === 100 && second >= 64 && second <= 127)
    );
  }

  /**
   * 判断 IPv6 是否私网或回环
   * @param {string} host 主机名
   * @returns {boolean} 是否私网
   */
  function isPrivateIpv6(host) {
    var normalized = host.toLowerCase();
    return (
      normalized === '::1' ||
      normalized === '::' ||
      normalized.indexOf('::ffff:') === 0 ||
      normalized.indexOf('fc') === 0 ||
      normalized.indexOf('fd') === 0 ||
      normalized.indexOf('fe80') === 0 ||
      normalized.indexOf('ff') === 0
    );
  }

  /**
   * 判断主机名是否私网
   * @param {string} hostname 主机名
   * @returns {boolean} 是否私网
   */
  function isPrivateHost(hostname) {
    var host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (!host) {
      return true;
    }
    if (host === 'localhost' || host === 'localhost.localdomain') {
      return true;
    }
    if (isPrivateIpv4(host) || isPrivateIpv6(host)) {
      return true;
    }
    return PRIVATE_SUFFIXES.some(function (suffix) {
      return host === suffix.slice(1) || host.slice(-suffix.length) === suffix;
    });
  }

  /**
   * 判断下载地址是否应被阻止
   * @param {string} url 原始地址
   * @param {boolean} allowPrivate 是否允许私网
   * @returns {{blocked: boolean, reason: string}} 判断结果
   */
  function inspectDownloadUrl(url, allowPrivate) {
    if (!url || !isAllowedScheme(url)) {
      return { blocked: true, reason: 'invalid-url' };
    }
    var parsed;
    try {
      parsed = new URL(url);
    } catch {
      return { blocked: true, reason: 'invalid-url' };
    }
    if (parsed.protocol === 'magnet:') {
      var xt = parsed.searchParams.get('xt') || '';
      return /^urn:(btih|btmh):/i.test(xt)
        ? { blocked: false, reason: '' }
        : { blocked: true, reason: 'invalid-url' };
    }
    if (!allowPrivate && isPrivateHost(parsed.hostname)) {
      return { blocked: true, reason: 'private-url' };
    }
    return { blocked: false, reason: '' };
  }

  /**
   * 规范化配对码
   * @param {string} input 用户输入
   * @returns {string|null} 规范化结果
   */
  function normalizePairingCode(input) {
    var normalized = String(input || '')
      .replace(/[\s-]/g, '')
      .toUpperCase()
      .replace(/O/g, '0')
      .replace(/[IL]/g, '1');
    return CODE_PATTERN.test(normalized) ? normalized : null;
  }

  /**
   * 格式化配对码
   * @param {string} code 配对码
   * @returns {string} 分组展示
   */
  function formatPairingCode(code) {
    return code.slice(0, 4) + '-' + code.slice(4);
  }

  /**
   * 从地址推断文件名
   * @param {string} url 地址
   * @returns {string|undefined} 文件名
   */
  function filenameFromUrl(url) {
    try {
      var parsed = new URL(url);
      if (parsed.protocol === 'magnet:') {
        return undefined;
      }
      var name = decodeURIComponent(parsed.pathname.split('/').pop() || '');
      return name || undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * 判断端口是否在候选范围
   * @param {number} port 端口
   * @returns {boolean} 是否合法
   */
  function isValidPort(port) {
    return Number.isInteger(port) && port > 0 && port < 65536;
  }

  global.YunaBridgePolicy = {
    isAllowedScheme: isAllowedScheme,
    isPrivateHost: isPrivateHost,
    inspectDownloadUrl: inspectDownloadUrl,
    normalizePairingCode: normalizePairingCode,
    formatPairingCode: formatPairingCode,
    filenameFromUrl: filenameFromUrl,
    isValidPort: isValidPort,
    alphabet: CROCKFORD,
  };
})(globalThis);
