// info 浏览器中继扩展连接管理：优先原生消息主机，失败时回退旧版 WebSocket 中继
// info 连接代际变化时统一重置调用与状态，避免旧链路消息污染新会话
(function (root) {
  'use strict';

  var protocol = root.YunaRelay.protocol;
  var tabsApi = root.YunaRelay.tabs;
  var identity = root.YunaRelay.identity;
  var callsApi = root.YunaRelay.calls;
  var relayRpc = root.YunaRelay.relayRpc;

  /** 重连间隔（毫秒） */
  var RECONNECT_MS = 30000;

  /**
   * 创建中继连接
   * @param {object} options 选项
   * @returns {object} 连接实例
   */
  function createRelayConnection(options) {
    var nativeHost = options && options.nativeHost ? options.nativeHost : protocol.NATIVE_HOST;
    var legacyPort = options && options.legacyPort ? options.legacyPort : protocol.LEGACY_RELAY_PORT;
    var onStatus = options && typeof options.onStatus === 'function' ? options.onStatus : function () {};
    var onRelayMessage =
      options && typeof options.onRelayMessage === 'function' ? options.onRelayMessage : function () {};
    var onPanelFrame =
      options && typeof options.onPanelFrame === 'function' ? options.onPanelFrame : function () {};
    var calls = new callsApi.RelayCalls();
    var chunks = protocol.createChunkCollector();
    var nativePort = null;
    var websocket = null;
    var mode = 'none';
    var linked = false;
    // info 浏览器拒绝原生主机端口时的原因（宿主未安装/策略阻止），供面板展示
    var hostError;
    var reconnectTimer = null;
    var disposed = false;

    /** 上报状态 */
    function reportStatus() {
      var status = { connected: linked, mode: mode, extensionVersion: readInstallVersion() };
      if (typeof hostError === 'string' && hostError.length > 0) {
        status.hostError = hostError;
      }
      onStatus(status);
    }

    /** 释放本链路持有的调试器附加计数（不主动分离，留给后续 attach 接管） */
    function releaseAttachments() {
      var module = root.YunaRelay.attachments;
      if (module && typeof module.releaseLink === 'function') {
        module.releaseLink();
      }
    }

    /** 读取版本戳 */
    function readInstallVersion() {
      var install = root.YunaInstall;
      return install && typeof install.version === 'string' ? install.version : undefined;
    }

    /** 安排重连 */
    function scheduleReconnect() {
      if (reconnectTimer !== null || disposed) {
        return;
      }
      reconnectTimer = setTimeout(function () {
        reconnectTimer = null;
        connect();
      }, RECONNECT_MS);
    }

    /** 发送消息到当前错误现场之外不会抛错 */
    function post(message) {
      try {
        // info 原生消息主机只转发 {t:'relay', line} 帧，其余类型会被丢弃；原生链路必须按 relay 行包装
        if (nativePort) {
          nativePort.postMessage({ t: 'relay', line: JSON.stringify(message) });
          return true;
        }
        if (websocket && websocket.readyState === WebSocket.OPEN) {
          websocket.send(JSON.stringify(message));
          return true;
        }
        return false;
      } catch (error) {
        return false;
      }
    }

    /** 发送 hello */
    async function sendHello() {
      try {
        var instances = await Promise.all([identity.instanceId(), identity.browserSession()]);
        var snapshots = await tabsApi.listTabSnapshots();
        var attached = await tabsApi.getAttachedTabIds();
        var install = root.YunaInstall || {};
        var hello = {
          t: 'hello',
          userAgent: typeof navigator !== 'undefined' && navigator.userAgent ? navigator.userAgent : 'chrome-extension',
          browserVersion:
            typeof navigator !== 'undefined' && navigator.userAgentData && navigator.userAgentData.brands
              ? String(navigator.userAgentData.brands.length)
              : 'unknown',
          tabs: snapshots,
          attachedTabIds: attached,
          discardedTabsProtocol: protocol.PROTOCOL.discardedTabs,
          instanceId: instances[0],
          browserSession: instances[1],
          panelProtocol: protocol.PROTOCOL.panel,
          overlayProtocol: protocol.PROTOCOL.overlay,
          teachProtocol: protocol.PROTOCOL.teach,
          downloadsProtocol: protocol.PROTOCOL.downloads,
          reloadProtocol: protocol.PROTOCOL.reload,
          pastSessionsProtocol: protocol.PROTOCOL.pastSessions,
          sessionResumeProtocol: protocol.SESSION_PROTOCOL.resume,
        };
        if (typeof install.version === 'string') {
          hello.ompVersion = install.version;
        }
        if (typeof install.build === 'string') {
          hello.ompBuild = install.build;
        }
        post(hello);
      } catch (error) {
        post({ t: 'busy', busy: false });
      }
    }

    /** 处理 relay 下发消息 */
    function handleRelayMessage(message) {
      if (!protocol.isRecord(message)) {
        return;
      }
      onRelayMessage(message);
      if (message.t === 'callResult') {
        calls.settle(message);
        return;
      }
      if (message.t === 'reload') {
        chrome.runtime.reload();
        return;
      }
      if (message.t === 'input') {
        // info 浮层可能尚未注入，统一走 overlayHost 确保脚本存在
        root.YunaRelay.overlayHost
          .command(message.tabId, { omp: 'overlay', op: 'input', input: message.input })
          .catch(function () {});
        return;
      }
      if (message.t === 'rpc') {
        relayRpc
          .runRelayRpc(message)
          .then(function (result) {
            post({ t: 'rpcResult', id: message.id, ok: true, result: result });
          })
          .catch(function (error) {
            post({ t: 'rpcResult', id: message.id, ok: false, error: protocol.errorMessage(error) });
          });
      }
    }

    /** 处理 relay JSON 行 */
    function handleRelayLine(line) {
      var message = protocol.parseLine(line);
      if (message) {
        handleRelayMessage(message);
      }
    }

    /** 处理原生消息 */
    function handleNativeMessage(message) {
      if (!protocol.isRecord(message)) {
        return;
      }
      if (message.t === 'linked') {
        linked = true;
        mode = 'native';
        hostError = undefined;
        dropWebSocket();
        reportStatus();
        void sendHello();
        return;
      }
      if (message.t === 'unlinked' || message.t === 'exit') {
        linked = false;
        mode = 'none';
        releaseAttachments();
        calls.failAll('中继链路已断开');
        reportStatus();
        if (websocket === null) {
          startLegacy();
        }
        scheduleReconnect();
        return;
      }
      if (message.t === 'relay' && typeof message.line === 'string') {
        handleRelayLine(message.line);
        return;
      }
      if (message.t === 'panel' && message.frame !== undefined) {
        onPanelFrame(message.frame);
        return;
      }
      if (message.t === 'chunk') {
        var line = chunks.push(message);
        if (typeof line === 'string') {
          handleRelayLine(line);
        }
      }
    }

    /** 断开旧的原生端口 */
    function dropNative() {
      var port = nativePort;
      nativePort = null;
      if (port) {
        try {
          port.disconnect();
        } catch (error) {
          // 端口可能已被 Chrome 关闭
        }
      }
    }

    /** 断开旧的 WebSocket */
    function dropWebSocket() {
      var socket = websocket;
      websocket = null;
      if (socket) {
        try {
          socket.close();
        } catch (error) {
          // 套接字可能已关闭
        }
      }
    }

    /** 尝试原生消息连接 */
    function connectNative() {
      if (disposed || nativePort) {
        return;
      }
      var port;
      try {
        port = chrome.runtime.connectNative(nativeHost);
      } catch (error) {
        startLegacy();
        scheduleReconnect();
        return;
      }
      nativePort = port;
      mode = 'native';
      reportStatus();
      port.onMessage.addListener(handleNativeMessage);
      port.onDisconnect.addListener(function () {
        if (nativePort === port) {
          nativePort = null;
        }
        var lastError = chrome.runtime.lastError;
        linked = false;
        mode = 'none';
        // info 记录浏览器给出的拒绝原因（宿主未安装/被策略阻止），供面板/状态展示
        hostError = lastError && lastError.message ? lastError.message : undefined;
        releaseAttachments();
        calls.failAll(hostError || '原生消息主机已断开');
        reportStatus();
        if (websocket === null) {
          startLegacy();
        }
        scheduleReconnect();
      });
      // info 主机未注册时端口已断开，postMessage 会抛错；此时回退旧 WebSocket 中继
      try {
        port.postMessage({ t: 'link', extensionId: chrome.runtime.id });
      } catch (error) {
        if (nativePort === port) {
          nativePort = null;
        }
        try {
          port.disconnect();
        } catch (disconnectError) {
          // 端口可能已关闭
        }
        linked = false;
        mode = 'none';
        hostError = error && error.message ? error.message : '原生消息端口不可用';
        reportStatus();
        startLegacy();
        return;
      }
      chrome.runtime
        .sendMessage({ omp: 'relay-status', status: { connected: false, mode: 'native' } })
        .catch(function () {});
    }

    /** 回退旧版 WebSocket 中继 */
    function startLegacy() {
      if (disposed || websocket) {
        return;
      }
      var socket;
      try {
        // info 中继服务只接受 /ext 升级路径，缺省会连到根路径导致握手失败
        socket = new WebSocket('ws://127.0.0.1:' + String(legacyPort) + '/ext');
      } catch (error) {
        scheduleReconnect();
        return;
      }
      websocket = socket;
      socket.onopen = function () {
        linked = true;
        mode = 'legacy';
        reportStatus();
        void sendHello();
      };
      socket.onmessage = function (event) {
        if (typeof event.data === 'string') {
          handleRelayLine(event.data);
        }
      };
      socket.onclose = function () {
        if (websocket === socket) {
          websocket = null;
        }
        linked = false;
        mode = 'none';
        releaseAttachments();
        calls.failAll('旧版中继已断开');
        reportStatus();
        scheduleReconnect();
      };
      socket.onerror = function () {
        // 关闭事件会统一处理
      };
    }

    /** 建立连接 */
    function connect() {
      if (disposed) {
        return;
      }
      dropWebSocket();
      dropNative();
      linked = false;
      chunks.reset();
      connectNative();
    }

    /** 发送一条 relay 消息 */
    function sendRelayMessage(message) {
      return post(message);
    }

    /** 发起一次 relay 调用，未连接时由调用管理器直接拒绝 */
    function callRelay(call) {
      return calls.start(call, post);
    }

    /** 关闭连接 */
    function dispose() {
      disposed = true;
      if (reconnectTimer !== null) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      releaseAttachments();
      calls.failAll('中继连接已关闭');
      dropNative();
      dropWebSocket();
      linked = false;
      mode = 'none';
      reportStatus();
    }

    /** 读取状态 */
    function getStatus() {
      var status = { connected: linked, mode: mode, extensionVersion: readInstallVersion() };
      if (typeof hostError === 'string' && hostError.length > 0) {
        status.hostError = hostError;
      }
      return status;
    }

    /** 发送一条侧栏对话帧到主进程 */
    function postPanel(frame) {
      try {
        if (nativePort) {
          nativePort.postMessage({ t: 'panel', frame: frame });
          return true;
        }
        return false;
      } catch (error) {
        return false;
      }
    }

    return {
      connect: connect,
      dispose: dispose,
      getStatus: getStatus,
      sendRelayMessage: sendRelayMessage,
      call: callRelay,
      startLegacy: startLegacy,
      postPanel: postPanel,
    };
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.relay = {
    createRelayConnection: createRelayConnection,
    RECONNECT_MS: RECONNECT_MS,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
