// info 侧边栏请求处理：状态、标签、截图、浮层选择、教学录制与模型目录
// info 所有结果直接回给 side panel 端口，错误向上抛出
(function (root) {
  'use strict';

  /**
   * 创建侧边栏请求处理器
   * @param {{getRelayStatus: function():object, readActiveTab: function(number):Promise<object|null>, teachCollector: object}} context 依赖
   */
  function createPanelRequestHandler(context) {
    return async function handlePanelRequest(request) {
      if (!request || typeof request.op !== 'string') {
        throw new Error('请求格式不合法');
      }
      switch (request.op) {
        case 'relayStatus':
          return context.getRelayStatus();
        case 'tabs':
          return await root.YunaRelay.tabs.listTabSnapshots();
        case 'activeTab':
          return await context.readActiveTab(request.windowId);
        case 'activateTab':
          await root.YunaRelay.tabs.focusTab(request.tabId);
          return null;
        case 'capture':
          return await root.YunaRelay.capture.captureTab(request.tabId, request);
        case 'pick':
          return await root.YunaRelay.overlayHost.command(request.tabId, {
            omp: 'overlay',
            op: 'pick',
            mode: request.mode === 'region' ? 'region' : 'element',
          });
        case 'cancelPick':
          await root.YunaRelay.overlayHost.command(request.tabId, { omp: 'overlay', op: 'cancelPick' });
          return null;
        case 'overlay':
          await root.YunaRelay.overlayHost.command(request.tabId, { omp: 'overlay', op: request.action });
          return null;
        case 'setActivity':
          await root.YunaRelay.overlayHost.command(request.tabId, {
            omp: 'overlay',
            op: 'activity',
            activity: request.activity,
            role: request.role,
          });
          return null;
        case 'teachStart':
          await root.YunaRelay.overlayHost.teachCommand(request.tabId, { omp: 'teach', op: 'start' });
          context.teachCollector.start(request.tabId);
          return null;
        case 'teachStop': {
          var tabId = context.teachCollector.currentTab();
          if (typeof tabId === 'number') {
            await root.YunaRelay.overlayHost
              .teachCommand(tabId, { omp: 'teach', op: 'stop' })
              .catch(function () {});
          }
          return await context.teachCollector.take();
        }
        case 'models': {
          var stored = await chrome.storage.local.get(root.YunaRelay.protocol.PANEL_STORAGE.models);
          var models = stored[root.YunaRelay.protocol.PANEL_STORAGE.models];
          return Array.isArray(models) ? models : [];
        }
        case 'reload':
          chrome.runtime.reload();
          return null;
        default:
          throw new Error('不支持的请求: ' + request.op);
      }
    };
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.panelHandlers = { createPanelRequestHandler: createPanelRequestHandler };
})(typeof globalThis !== 'undefined' ? globalThis : self);
