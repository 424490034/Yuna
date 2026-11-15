(function (global) {
  'use strict';

  /** HTML 类型 */
  var HTML_TYPES = ['text/html', 'application/xhtml+xml'];

  /** HTML 后缀 */
  var HTML_EXTENSIONS = ['.html', '.htm', '.xhtml'];

  /** 解析长度 */
  function parseLength(value) {
    if (value === null) {
      return null;
    }
    var parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  /** 判断 HTML 类型 */
  function isHtmlType(value) {
    var essence = String(value || '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    return HTML_TYPES.indexOf(essence) >= 0;
  }

  /** 判断 HTML 下载 */
  function looksLikeHtmlDownload(itemMime, suggestedFilename) {
    if (itemMime && isHtmlType(itemMime)) {
      return true;
    }
    var name = String(suggestedFilename || '').toLowerCase();
    return HTML_EXTENSIONS.some(function (extension) {
      return name.slice(-extension.length) === extension;
    });
  }

  /**
   * 判断 GET 重放是否忠实
   * @param {object} input 判断输入
   * @returns {boolean} 是否可重放
   */
  function isFaithfulReplay(input) {
    if (input.probedContentType === null) {
      return true;
    }
    if (!isHtmlType(input.probedContentType)) {
      return true;
    }
    return looksLikeHtmlDownload(
      input.itemMime,
      input.suggestedFilename,
    );
  }

  /**
   * 探测下载大小与内容类型
   * @param {string} url 下载地址
   * @param {number} timeoutMs 总预算
   * @returns {Promise<object>} 探测结果
   */
  async function probeTarget(url, timeoutMs) {
    var budget = typeof timeoutMs === 'number' ? timeoutMs : 3000;
    var deadline = Date.now() + budget;
    var contentType = null;
    var headOutcome = 'no-length';
    var fetchImpl = globalThis.fetch.bind(globalThis);

    /** 完成探测 */
    function finish(sizeBytes, outcome) {
      return {
        sizeBytes: sizeBytes,
        contentType: contentType,
        outcome: outcome,
        headOutcome: headOutcome,
      };
    }

    try {
      var head = await fetchImpl(url, {
        method: 'HEAD',
        credentials: 'include',
        signal: AbortSignal.timeout(budget),
      });
      if (head.ok) {
        contentType = head.headers.get('content-type');
        var headLength = parseLength(head.headers.get('content-length'));
        if (headLength !== null) {
          headOutcome = 'length';
          return finish(headLength, 'head-length');
        }
      } else {
        headOutcome = 'http-' + head.status;
      }
    } catch {
      headOutcome = 'request-failed';
    }

    var remaining = deadline - Date.now();
    if (remaining <= 0) {
      return finish(null, 'budget-exhausted');
    }
    try {
      var ranged = await fetchImpl(url, {
        method: 'GET',
        credentials: 'include',
        headers: { Range: 'bytes=0-0' },
        signal: AbortSignal.timeout(remaining),
      });
      try {
        if (!ranged.ok) {
          return finish(null, 'range-http-' + ranged.status);
        }
        contentType =
          ranged.headers.get('content-type') || contentType;
        var lengthValue =
          ranged.status === 206
            ? String(ranged.headers.get('content-range') || '').split('/')[1]
            : ranged.headers.get('content-length');
        var sizeBytes = parseLength(lengthValue || null);
        return finish(
          sizeBytes,
          sizeBytes === null ? 'range-no-length' : 'range-length',
        );
      } finally {
        if (ranged.body) {
          await ranged.body.cancel().catch(function () {});
        }
      }
    } catch {
      return finish(
        null,
        Date.now() >= deadline ? 'budget-exhausted' : 'range-request-failed',
      );
    }
  }

  global.YunaTakeoverProbe = {
    probeTarget: probeTarget,
    isFaithfulReplay: isFaithfulReplay,
  };
})(globalThis);
