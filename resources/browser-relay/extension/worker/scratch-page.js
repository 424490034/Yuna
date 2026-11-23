// info 浏览器中继扩展临时页面：为一次性导航创建后台标签，用后无论成败都关闭
// info 临时标签只服务单次调用，不进入中继标签快照与标签组
(function (root) {
  'use strict';

  /** 默认等待页面完成的时间（毫秒） */
  var DEFAULT_WAIT_MS = 15000;

  /** 轮询间隔（毫秒） */
  var POLL_MS = 100;

  /** 等待指定毫秒 */
  function delay(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  /**
   * 等待标签加载完成，超时返回当前标签
   * @param {object} chromeApi Chrome 扩展 API
   * @param {number} tabId 标签 id
   * @param {number} timeoutMs 等待上限
   * @returns {Promise<object>} 标签对象
   */
  async function waitForComplete(chromeApi, tabId, timeoutMs) {
    var deadline = Date.now() + Math.max(0, timeoutMs);
    for (;;) {
      var tab = await chromeApi.tabs.get(tabId);
      if (!tab || tab.status === 'complete') {
        return tab || { id: tabId };
      }
      if (Date.now() >= deadline) {
        return tab;
      }
      await delay(POLL_MS);
    }
  }

  /**
   * 打开临时标签并执行任务，结束后关闭标签
   * @param {object} chromeApi Chrome 扩展 API
   * @param {{url:string, active?:boolean, timeoutMs?:number}} options 打开参数
   * @param {Function} use 任务函数
   * @returns {Promise<unknown>} 任务结果
   */
  async function withScratchPage(chromeApi, options, use) {
    var created = await chromeApi.tabs.create({
      url: options.url,
      active: options.active === true,
    });
    if (!created || typeof created.id !== 'number') {
      throw new Error('临时标签创建失败');
    }
    var tabId = created.id;
    try {
      var tab = await waitForComplete(chromeApi, tabId, options.timeoutMs || DEFAULT_WAIT_MS);
      return await use({
        tabId: tabId,
        url: typeof tab.url === 'string' && tab.url.length > 0 ? tab.url : options.url,
        tab: tab,
      });
    } finally {
      await chromeApi.tabs.remove(tabId).catch(function () {});
    }
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.scratchPage = {
    DEFAULT_WAIT_MS: DEFAULT_WAIT_MS,
    waitForComplete: waitForComplete,
    withScratchPage: withScratchPage,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
