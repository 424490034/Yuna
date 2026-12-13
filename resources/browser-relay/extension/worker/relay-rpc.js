// info 浏览器中继扩展 RPC 执行：调试器附加/分离/命令、标签创建关闭与标签组
// info 每个 RPC 直接映射到 Chrome 扩展 API，失败原样返回给 relay
(function (root) {
  'use strict';

  var tabsApi = root.YunaRelay.tabs;
  // info 调试器附加共享：同一标签的重复 attach/detach 按计数复用与延迟分离
  var attachments = root.YunaRelay.attachments;

  /**
   * 执行一条 relay RPC
   * @param {object} request RPC 请求
   * @returns {Promise<unknown>} 执行结果
   */
  async function runRelayRpc(request) {
    switch (request.op) {
      case 'attach':
        await attachments.attachTab(request.tabId, function () {
          return chrome.debugger.attach({ tabId: request.tabId }, '1.3');
        });
        return {};
      case 'detach':
        await attachments.detachTab(request.tabId, function () {
          return chrome.debugger.detach({ tabId: request.tabId });
        });
        return {};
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
        await root.YunaRelay.overlayHost.command(request.tabId, { omp: 'overlay', op: request.action });
        return {};
      case 'selectOptions':
        return await root.YunaRelay.selectOptions.run(chrome, request);
      case 'pageShot':
        return await root.YunaRelay.pageShot.capturePageShot(chrome, request);
      default:
        throw new Error('不支持的 RPC: ' + String(request.op));
    }
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.relayRpc = {
    runRelayRpc: runRelayRpc,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
