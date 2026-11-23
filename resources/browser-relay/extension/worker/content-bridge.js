// info 页面内容脚本事件桥：转发浮层事件并汇聚教学录制步骤
// info 标签关闭时清理注入记录
(function (root) {
  'use strict';

  /**
   * 安装内容脚本事件桥
   * @param {{broadcastPanelEvent: function(object):void, teachCollector: object}} context 依赖
   */
  function installContentBridge(context) {
    chrome.runtime.onMessage.addListener(function (message, sender, respond) {
      if (!message || typeof message !== 'object') {
        return false;
      }
      var tabId = sender && sender.tab && typeof sender.tab.id === 'number' ? sender.tab.id : null;
      if (message.omp === 'overlay-event') {
        if (tabId !== null) {
          context.broadcastPanelEvent({ event: 'overlay', tabId: tabId, action: message.op });
        }
        respond(true);
        return false;
      }
      if (message.omp === 'teach-step') {
        var step = context.teachCollector.add(message.step);
        if (step) {
          context.broadcastPanelEvent({ event: 'teachStep', step: step });
        }
        respond(true);
        return false;
      }
      return false;
    });
    chrome.tabs.onRemoved.addListener(function (tabId) {
      root.YunaRelay.overlayHost.forget(tabId);
    });
    chrome.tabs.onUpdated.addListener(function (tabId, changeInfo) {
      // info 页面导航会销毁内容脚本，清掉注入缓存以便下次重新注入
      if (changeInfo && changeInfo.status === 'loading') {
        root.YunaRelay.overlayHost.forget(tabId);
      }
    });
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.contentBridge = { installContentBridge: installContentBridge };
})(typeof globalThis !== 'undefined' ? globalThis : self);
