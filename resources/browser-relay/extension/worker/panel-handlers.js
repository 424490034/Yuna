// info 侧边栏请求处理：状态、标签、截图、浮层选择、教学录制与模型目录
// info 所有结果直接回给 side panel 端口，错误向上抛出
(function (root) {
  'use strict';

  /** 判断是否为旧 relay 不支持历史会话的错误 */
  function isUnsupportedPastSessionsError(error) {
    var message = root.YunaRelay.protocol.errorMessage(error).toLowerCase();
    return (
      message.indexOf('unknown') >= 0 ||
      message.indexOf('unsupported') >= 0 ||
      message.indexOf('not supported') >= 0 ||
      message.indexOf('不支持') >= 0
    );
  }

  /**
   * 创建侧边栏请求处理器
   * @param {{getRelayStatus: function():object, readActiveTab: function(number):Promise<object|null>, teachCollector: object, callRelay?: function(object):Promise<unknown>}} context 依赖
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
          // info Yuna 面板通道：经 postPanel 转发主进程取 IDE 模型目录，结果以 models 帧回推
          if (typeof context.postPanel === 'function') {
            context.postPanel(request);
            return null;
          }
          // info 旧链路回退：读本地缓存的模型目录
          var stored = await chrome.storage.local.get(root.YunaRelay.protocol.PANEL_STORAGE.models);
          var models = stored[root.YunaRelay.protocol.PANEL_STORAGE.models];
          return Array.isArray(models) ? models : [];
        }
        case 'pastSessions': {
          // info Yuna 面板通道：经 postPanel 转发到主进程，结果以 panel 事件流回
          if (typeof context.postPanel === 'function') {
            context.postPanel(request);
            return null;
          }
          var cwds = request.cwds;
          if (
            !Array.isArray(cwds) ||
            cwds.some(function (item) {
              return typeof item !== 'string' || item.length === 0;
            })
          ) {
            throw new Error('pastSessions requires the cwds to list');
          }
          if (typeof context.callRelay !== 'function') {
            throw new Error('中继未连接，无法获取历史会话');
          }
          try {
            var sessions = await context.callRelay({ op: 'pastSessions', cwds: cwds.slice() });
            // info relay 可能返回全量列表，这里按请求目录再过滤并按路径去重
            return root.YunaRelay.protocol.listPastSessions(sessions, cwds);
          } catch (error) {
            // info 旧 relay 不识别 pastSessions 时降级为空列表，避免面板整体失败
            if (isUnsupportedPastSessionsError(error)) {
              return [];
            }
            throw error;
          }
        }
        case 'open':
        case 'send':
        case 'cancel':
          // info 对话 op 经 panel-chat 通道发往主进程，结果以 panel 事件流回
          if (typeof context.postPanel === 'function') {
            context.postPanel(request);
          }
          return null;
        case 'panelData': {
          // info 侧栏设置/快捷指令/建议词的读写，仅允许已知键，写入后由 storage.onChanged 触发定时重算
          var allowed = [
            root.YunaRelay.protocol.PANEL_STORAGE.settings,
            root.YunaRelay.protocol.PANEL_STORAGE.shortcuts,
            root.YunaRelay.protocol.PANEL_STORAGE.suggestions,
          ];
          if (allowed.indexOf(request.key) < 0) {
            throw new Error('不支持的存储键: ' + String(request.key));
          }
          if (request.action === 'set') {
            var patch = {};
            patch[request.key] = request.value;
            await chrome.storage.local.set(patch);
            return null;
          }
          var stored = await chrome.storage.local.get(request.key);
          return stored[request.key] === undefined ? null : stored[request.key];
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
