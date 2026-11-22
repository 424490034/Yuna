// info 浏览器中继扩展 RPC 执行：调试器附加/分离/命令、标签创建关闭与标签组
// info 每个 RPC 直接映射到 Chrome 扩展 API，失败原样返回给 relay
(function (root) {
  'use strict';

  var tabsApi = root.YunaRelay.tabs;
  /** 记录由 relay 主动分离的标签，便于区分 detach 原因 */
  var relayDetachedTabs = new Set();

  /**
   * 执行一条 relay RPC
   * @param {object} request RPC 请求
   * @returns {Promise<unknown>} 执行结果
   */
  async function runRelayRpc(request) {
    switch (request.op) {
      case 'attach':
        await chrome.debugger.attach({ tabId: request.tabId }, '1.3');
        return {};
      case 'detach':
        relayDetachedTabs.add(request.tabId);
        try {
          await chrome.debugger.detach({ tabId: request.tabId });
          return {};
        } catch (error) {
          relayDetachedTabs.delete(request.tabId);
          throw error;
        }
      case 'send': {
        var target = request.sessionId
          ? { tabId: request.tabId, sessionId: request.sessionId }
          : { tabId: request.tabId };
        return await chrome.debugger.sendCommand(target, request.method, request.params);
      }
      case 'createTab': {
        var snapshot = await tabsApi.createTab(request.url, request.active !== false);
        return { tab: snapshot };
      }
      case 'removeTab':
        await tabsApi.removeTab(request.tabId);
        return {};
      case 'activateTab':
        await tabsApi.focusTab(request.tabId);
        return {};
      case 'group':
        return await tabsApi.groupTabs(request.tabIds, request.title, request.color);
      case 'ungroup':
        await tabsApi.ungroupTabs(request.tabIds);
        return {};
      case 'findDownload':
        return null;
      case 'overlay':
        await chrome.tabs.sendMessage(
          request.tabId,
          { omp: 'overlay', op: request.action },
          { frameId: 0 },
        );
        return {};
      case 'selectOptions':
        return await root.YunaRelay.selectOptions.run(chrome, request);
      case 'pageShot':
        return await root.YunaRelay.pageShot.capturePageShot(chrome, request);
      default:
        throw new Error('不支持的 RPC: ' + String(request.op));
    }
  }

  /** 判断标签是否由 relay 主动分离 */
  function consumeRelayDetach(tabId) {
    var existed = relayDetachedTabs.has(tabId);
    relayDetachedTabs.delete(tabId);
    return existed;
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.relayRpc = {
    runRelayRpc: runRelayRpc,
    consumeRelayDetach: consumeRelayDetach,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
