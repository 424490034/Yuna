// info 浏览器下载配对：把页面调试器上报的下载（按 guid）与浏览器下载项配对，得到发起标签与保存路径
// info 页面先通过 Page.downloadWillBegin 上报 guid 与地址，浏览器随后创建下载项，二者按地址配对
(function (root) {
  'use strict';

  /** 上报与下载项的默认配对有效期（毫秒）：超时的上报不再认领新下载 */
  var DEFAULT_PAIRING_MS = 5000;

  /** 等待下载项的默认超时（毫秒） */
  var DEFAULT_WAIT_TIMEOUT_MS = 60000;

  /**
   * 取路径最后一段
   * @param {string} file 路径
   * @returns {string} 文件名
   */
  function basename(file) {
    if (typeof file !== 'string' || file.length === 0) {
      return '';
    }
    return file.slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')) + 1);
  }

  /**
   * 创建下载配对器
   * @param {{now?: function():number, pairingMs?: number, waitTimeoutMs?: number}} options 选项
   * @returns {object} 配对器
   */
  function createDownloadPairing(options) {
    var settings = options && typeof options === 'object' ? options : {};
    var now =
      typeof settings.now === 'function'
        ? settings.now
        : function () {
            return Date.now();
          };
    var pairingMs = typeof settings.pairingMs === 'number' ? settings.pairingMs : DEFAULT_PAIRING_MS;
    var waitTimeoutMs =
      typeof settings.waitTimeoutMs === 'number' ? settings.waitTimeoutMs : DEFAULT_WAIT_TIMEOUT_MS;

    /** 等待浏览器创建下载项的上报，按时间从旧到新 */
    var reports = [];
    /** 已配对的下载记录，按 guid 或下载 id 索引 */
    var records = new Map();
    /** 下载 id 到记录的索引 */
    var byDownloadId = new Map();
    /** 等待下载项的调用 */
    var waiters = [];
    /** 下载记录监听器 */
    var listeners = [];

    /**
     * 清掉过期的上报
     * @returns {void}
     */
    function dropAgedReports() {
      var oldest = now() - pairingMs;
      while (reports.length > 0 && reports[0].at < oldest) {
        reports.shift();
      }
    }

    /**
     * 记录页面上报的下载
     * @param {{guid: string, tabId: number, url: string, suggestedFilename?: string}} input 上报内容
     * @returns {void}
     */
    function report(input) {
      if (!input || typeof input.guid !== 'string' || input.guid.length === 0) {
        return;
      }
      if (typeof input.tabId !== 'number' || !Number.isInteger(input.tabId)) {
        return;
      }
      var url = typeof input.url === 'string' ? input.url : '';
      if (url.length === 0) {
        return;
      }
      dropAgedReports();
      var duplicate = reports.some(function (item) {
        return item.guid === input.guid;
      });
      if (duplicate) {
        return;
      }
      reports.push({
        guid: input.guid,
        tabId: input.tabId,
        url: url,
        suggestedFilename:
          typeof input.suggestedFilename === 'string' ? input.suggestedFilename : '',
        at: now(),
      });
    }

    /**
     * 读取某个 guid 的上报
     * @param {string} guid 下载 guid
     * @returns {object|null} 上报
     */
    function findReport(guid) {
      dropAgedReports();
      for (var index = 0; index < reports.length; index += 1) {
        if (reports[index].guid === guid) {
          return reports[index];
        }
      }
      return null;
    }

    /**
     * 为浏览器下载项认领最早的同地址上报
     * @param {object} item 浏览器下载项
     * @returns {object|null} 被认领的上报
     */
    function claimReport(item) {
      dropAgedReports();
      var url = typeof item.finalUrl === 'string' && item.finalUrl.length > 0 ? item.finalUrl : item.url;
      for (var index = 0; index < reports.length; index += 1) {
        if (reports[index].url === url) {
          return reports.splice(index, 1)[0];
        }
      }
      return null;
    }

    /**
     * 构造下载记录
     * @param {object} item 浏览器下载项
     * @param {object|null} report 认领的上报
     * @returns {object} 下载记录
     */
    function buildRecord(item, report) {
      var savePath = typeof item.filename === 'string' ? item.filename : '';
      return {
        guid: report ? report.guid : '',
        downloadId: typeof item.id === 'number' ? item.id : -1,
        tabId: report ? report.tabId : undefined,
        url: typeof item.finalUrl === 'string' && item.finalUrl.length > 0 ? item.finalUrl : item.url,
        suggestedFilename: report ? report.suggestedFilename : '',
        savePath: savePath,
        filename: basename(savePath),
        state: typeof item.state === 'string' ? item.state : 'in_progress',
      };
    }

    /**
     * 广播下载记录
     * @param {object} record 下载记录
     * @returns {void}
     */
    function notify(record) {
      for (var index = 0; index < listeners.length; index += 1) {
        try {
          listeners[index](record);
        } catch (error) {
          // 单个监听器失败不影响其他监听器
        }
      }
    }

    /**
     * 判断记录是否满足等待条件
     * @param {object} record 下载记录
     * @param {object} query 等待条件
     * @returns {boolean} 是否匹配
     */
    function matches(record, query) {
      if (!record) {
        return false;
      }
      if (typeof query.guid === 'string' && query.guid.length > 0 && record.guid !== query.guid) {
        return false;
      }
      if (typeof query.url === 'string' && query.url.length > 0 && record.url !== query.url) {
        return false;
      }
      if (typeof query.filename === 'string' && query.filename.length > 0) {
        var wanted = basename(query.filename).toLowerCase();
        var suggested = basename(record.suggestedFilename).toLowerCase();
        var saved = record.filename.toLowerCase();
        if (wanted !== suggested && wanted !== saved) {
          return false;
        }
      }
      return true;
    }

    /**
     * 在所有记录中查找满足条件的一项
     * @param {object} query 等待条件
     * @returns {object|null} 记录
     */
    function findRecord(query) {
      if (typeof query.guid === 'string' && query.guid.length > 0 && records.has(query.guid)) {
        return records.get(query.guid);
      }
      var found = null;
      byDownloadId.forEach(function (record) {
        if (!found && matches(record, query)) {
          found = record;
        }
      });
      return found;
    }

    /**
     * 唤醒满足条件的等待者
     * @param {object} record 新记录
     * @returns {void}
     */
    function settleWaiters(record) {
      for (var index = waiters.length - 1; index >= 0; index -= 1) {
        var waiter = waiters[index];
        if (!matches(record, waiter.query)) {
          continue;
        }
        waiters.splice(index, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(record);
      }
    }

    /**
     * 登记浏览器创建的新下载项
     * @param {object} item 浏览器下载项
     * @returns {object} 下载记录
     */
    function created(item) {
      var report = claimReport(item);
      var record = buildRecord(item, report);
      if (record.guid.length > 0) {
        records.set(record.guid, record);
      }
      if (record.downloadId >= 0) {
        byDownloadId.set(record.downloadId, record);
      }
      notify(record);
      settleWaiters(record);
      return record;
    }

    /**
     * 更新浏览器下载项的状态
     * @param {object} item 浏览器下载项
     * @returns {object|null} 更新后的记录
     */
    function changed(item) {
      if (!item || typeof item.id !== 'number' || !byDownloadId.has(item.id)) {
        return null;
      }
      var record = byDownloadId.get(item.id);
      if (typeof item.filename === 'string' && item.filename.length > 0) {
        record.savePath = item.filename;
        record.filename = basename(item.filename);
      }
      if (typeof item.state === 'string') {
        record.state = item.state;
      }
      if (record.guid.length > 0) {
        records.set(record.guid, record);
      }
      notify(record);
      settleWaiters(record);
      return record;
    }

    /**
     * 等待一项下载
     * @param {{guid?: string, url?: string, filename?: string, timeoutMs?: number}} query 等待条件
     * @returns {Promise<object>} 下载记录
     */
    function wait(query) {
      var input = query && typeof query === 'object' ? query : {};
      var existing = findRecord(input);
      if (existing) {
        return Promise.resolve(existing);
      }
      var timeoutMs = typeof input.timeoutMs === 'number' ? input.timeoutMs : waitTimeoutMs;
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () {
          var position = waiters.indexOf(waiter);
          if (position >= 0) {
            waiters.splice(position, 1);
          }
          reject(new Error('等待下载超时'));
        }, timeoutMs);
        var waiter = { query: input, resolve: resolve, reject: reject, timer: timer };
        waiters.push(waiter);
      });
    }

    /**
     * 读取某个 guid 的上报标签
     * @param {string} guid 下载 guid
     * @returns {number|undefined} 标签 id
     */
    function tabIdForGuid(guid) {
      var reportItem = findReport(guid);
      return reportItem ? reportItem.tabId : undefined;
    }

    /**
     * 注册下载记录监听器
     * @param {function(object):void} listener 监听器
     * @returns {void}
     */
    function onRecord(listener) {
      if (typeof listener === 'function') {
        listeners.push(listener);
      }
    }

    return {
      report: report,
      created: created,
      changed: changed,
      wait: wait,
      tabIdForGuid: tabIdForGuid,
      onRecord: onRecord,
    };
  }

  /**
   * 允许某个站点连续下载多个文件而不弹出浏览器提示
   * @param {string} url 页面地址
   * @returns {Promise<object>} 设置结果
   */
  async function allowAutomaticDownloads(url) {
    var site;
    try {
      site = new URL(url);
    } catch (error) {
      throw new Error('不是合法的网址: ' + String(url));
    }
    var origin = site.origin;
    var settings = chrome.contentSettings && chrome.contentSettings.automaticDownloads;
    if (!settings || (site.protocol !== 'http:' && site.protocol !== 'https:')) {
      return { origin: origin, setting: null, changed: false };
    }
    var primaryUrl = origin + '/';
    var before = (await settings.get({ primaryUrl: primaryUrl })).setting;
    if (before === 'allow') {
      return { origin: origin, setting: before, changed: false };
    }
    await settings.set({ primaryPattern: site.protocol + '//' + site.host + '/*', setting: 'allow' });
    var after = (await settings.get({ primaryUrl: primaryUrl })).setting;
    return { origin: origin, setting: after, changed: after !== before };
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.downloadPairing = {
    createDownloadPairing: createDownloadPairing,
    allowAutomaticDownloads: allowAutomaticDownloads,
    DEFAULT_PAIRING_MS: DEFAULT_PAIRING_MS,
    DEFAULT_WAIT_TIMEOUT_MS: DEFAULT_WAIT_TIMEOUT_MS,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
