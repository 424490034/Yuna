// info 浏览器中继扩展调试器附加共享：同一标签的多次 attach 只真正附加一次，最后一个 detach 才分离
// info Chrome 每个扩展对同一标签仅允许一个 debugger 附加，多会话重复 attach 会报「已附加」；此处按标签计数复用
// info 未持有计数的附加（扩展重载或上次遗留）在 attach 报「已附加」时接管，避免直接失败
(function (root) {
  'use strict';

  /** Chrome 第二次附加时返回的拒绝报文 */
  var ALREADY_ATTACHED = /Another debugger is already attached/i;

  /** 每个标签当前的持有计数 */
  var holders = new Map();

  /** 每个标签进行中的 attach/detach，后续操作排队等待其结束 */
  var pending = new Map();

  /** 由 relay 主动发起 detach 的标签，用于区分 onDetach 原因 */
  var detaching = new Set();

  /**
   * 串行执行某个标签的附加/分离操作
   * @param {number} tabId 标签 id
   * @param {function():Promise<void>} op 操作
   * @returns {Promise<void>} 操作结果
   */
  function serialize(tabId, op) {
    var previous = pending.get(tabId) || Promise.resolve();
    var run = previous.then(op);
    var settled = run.catch(function () {});
    pending.set(tabId, settled);
    settled.then(function () {
      if (pending.get(tabId) === settled) {
        pending.delete(tabId);
      }
    });
    return run;
  }

  /**
   * 附加标签：已有持有则仅增加计数，首个持有才调用真正的 chrome.debugger.attach
   * @param {number} tabId 标签 id
   * @param {function():Promise<void>} attach 真正的附加动作
   * @returns {Promise<void>} 附加结果
   */
  function attachTab(tabId, attach) {
    return serialize(tabId, async function () {
      var count = holders.get(tabId) || 0;
      if (count > 0) {
        holders.set(tabId, count + 1);
        return;
      }
      try {
        await attach();
      } catch (error) {
        // info 已被本扩展附加（重载遗留/接管）时视为成功，直接复用现有附加
        if (!ALREADY_ATTACHED.test(String(error))) {
          throw error;
        }
      }
      holders.set(tabId, 1);
    });
  }

  /**
   * 分离标签：仍有其他持有则仅减少计数，最后一个持有才真正 chrome.debugger.detach
   * @param {number} tabId 标签 id
   * @param {function():Promise<void>} detach 真正的分离动作
   * @returns {Promise<void>} 分离结果
   */
  function detachTab(tabId, detach) {
    return serialize(tabId, async function () {
      var count = holders.get(tabId) || 0;
      if (count > 1) {
        holders.set(tabId, count - 1);
        return;
      }
      holders.delete(tabId);
      detaching.add(tabId);
      try {
        await detach();
      } catch (error) {
        detaching.delete(tabId);
        throw error;
      }
    });
  }

  /**
   * 链路整体释放：清空持有计数，遗留下来的附加交由后续 attach 接管
   * @returns {void}
   */
  function releaseLink() {
    holders.clear();
  }

  /**
   * Chrome 结束标签附加（onDetach）：清空持有计数
   * @param {number} tabId 标签 id
   * @returns {boolean} 是否为 relay 主动发起的分离
   */
  function attachmentEnded(tabId) {
    holders.delete(tabId);
    return detaching.delete(tabId);
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.attachments = {
    attachTab: attachTab,
    detachTab: detachTab,
    releaseLink: releaseLink,
    attachmentEnded: attachmentEnded,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
