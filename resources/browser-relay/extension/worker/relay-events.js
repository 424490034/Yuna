// info 浏览器中继扩展事件转发：调试器事件、标签生命周期事件
// info 事件通过统一 emit 出口发送给 relay，保持消息形状稳定
(function (root) {
  'use strict';

  var tabsApi = root.YunaRelay.tabs;
  // info 附加共享模块负责区分 relay 主动分离与外部原因
  var attachments = root.YunaRelay.attachments;

  /**
   * 安装事件监听
   * @param {function(object):void} emit 事件出口
   */
  function installRelayEvents(emit) {
    chrome.debugger.onEvent.addListener(function (source, method, params) {
      if (!source || typeof source.tabId !== 'number') {
        return;
      }
      var message = { t: 'cdpEvent', tabId: source.tabId, method: method };
      if (typeof source.sessionId === 'string') {
        message.sessionId = source.sessionId;
      }
      if (params && typeof params === 'object') {
        message.params = params;
      }
      emit(message);
    });
    chrome.debugger.onDetach.addListener(function (source, reason) {
      if (!source || typeof source.tabId !== 'number') {
        return;
      }
      emit({
        t: 'detached',
        tabId: source.tabId,
        reason: typeof reason === 'string' ? reason : 'unknown',
        relayInitiated: attachments.attachmentEnded(source.tabId),
      });
    });
    tabsApi.installTabEvents(emit);
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.relayEvents = {
    installRelayEvents: installRelayEvents,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
