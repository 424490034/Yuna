// info 调试器归属探测：用探针命令确认已附加的标签属于本扩展，过滤其它扩展或开发者工具占据的标签
// info 用于服务工作线程重启或中继重连后的归属校正，避免把别人的附加当作自己的
(function (root) {
  'use strict';

  /** 归属探针命令：浏览器进程直接应答，不受页面阻塞或崩溃影响 */
  var OWNERSHIP_PROBE = 'Target.getTargetInfo';

  /** 归属探针超时（毫秒） */
  var PROBE_TIMEOUT_MS = 1500;

  /**
   * 超时包装
   * @param {Promise<*>} promise 原任务
   * @param {number} timeoutMs 超时毫秒
   * @returns {Promise<*>} 超时后的结果
   */
  function withTimeout(promise, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        reject(new Error('调试器归属探测超时'));
      }, timeoutMs);
      promise.then(
        function (value) {
          clearTimeout(timer);
          resolve(value);
        },
        function (error) {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }

  /**
   * 探测某个标签的调试器是否属于本扩展
   * @param {number} tabId 标签 id
   * @param {number} timeoutMs 超时毫秒
   * @returns {Promise<boolean>} 是否属于本扩展
   */
  async function probeOwner(tabId, timeoutMs) {
    try {
      await withTimeout(
        chrome.debugger.sendCommand({ tabId: tabId }, OWNERSHIP_PROBE),
        typeof timeoutMs === 'number' ? timeoutMs : PROBE_TIMEOUT_MS,
      );
      return true;
    } catch (error) {
      return false;
    }
  }

  /**
   * 过滤出本扩展真正附加的标签
   * @param {Array<{attached: boolean, tabId?: number}>} targets 调试器目标
   * @param {function(number):Promise<*>} probe 探针
   * @returns {Promise<number[]>} 本扩展附加的标签 id
   */
  async function ownedDebuggerTabs(targets, probe) {
    var list = Array.isArray(targets) ? targets : [];
    var owned = await Promise.all(
      list.map(async function (target) {
        if (!target || target.attached !== true || typeof target.tabId !== 'number') {
          return undefined;
        }
        try {
          await probe(target.tabId);
          return target.tabId;
        } catch (error) {
          return undefined;
        }
      }),
    );
    return owned.filter(function (tabId) {
      return typeof tabId === 'number';
    });
  }

  /**
   * 读取本扩展真正附加的标签 id
   * @returns {Promise<number[]>} 标签 id 列表
   */
  async function readOwnedAttachedTabIds() {
    if (!chrome.debugger || typeof chrome.debugger.getTargets !== 'function') {
      return [];
    }
    var targets = await chrome.debugger.getTargets();
    return await ownedDebuggerTabs(targets, function (tabId) {
      return chrome.debugger.sendCommand({ tabId: tabId }, OWNERSHIP_PROBE);
    });
  }

  /**
   * 判断某个标签当前的附加是否属于本扩展
   * @param {number} tabId 标签 id
   * @returns {Promise<boolean>} 未被附加时返回 true（可安全新附加），被占用时返回是否属于本扩展
   */
  async function isAttachableByUs(tabId) {
    if (!chrome.debugger || typeof chrome.debugger.getTargets !== 'function') {
      return true;
    }
    var targets = await chrome.debugger.getTargets();
    var target = null;
    for (var index = 0; index < targets.length; index += 1) {
      if (targets[index] && targets[index].tabId === tabId && targets[index].attached === true) {
        target = targets[index];
        break;
      }
    }
    if (!target) {
      return true;
    }
    return await probeOwner(tabId);
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.debuggerOwnership = {
    OWNERSHIP_PROBE: OWNERSHIP_PROBE,
    probeOwner: probeOwner,
    ownedDebuggerTabs: ownedDebuggerTabs,
    readOwnedAttachedTabIds: readOwnedAttachedTabIds,
    isAttachableByUs: isAttachableByUs,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
