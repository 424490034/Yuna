(function (global) {
  'use strict';

  var constants = global.YunaBridgeConstants || {};

  /**
   * 创建扩展到本地桥的 WebSocket 客户端
   * @param {object} options 配置
   * @returns {object} 客户端
   */
  function createSocketClient(options) {
    var socket = null;
    var reconnectTimer = null;
    var reconnectDelay = constants.reconnectBaseMs || 2000;
    var manualClose = false;
    var connected = false;

    /**
     * 清理重连定时器
     */
    function clearReconnect() {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    }

    /**
     * 安排重连
     */
    async function scheduleReconnect() {
      if (manualClose || reconnectTimer) {
        return;
      }
      var config = await options.getConfig();
      if (!config.token) {
        return;
      }
      reconnectTimer = setTimeout(function () {
        reconnectTimer = null;
        void connect();
      }, reconnectDelay);
      reconnectDelay = Math.min(
        reconnectDelay * 2,
        constants.reconnectMaxMs || 60000,
      );
    }

    /**
     * 建立连接
     */
    async function connect() {
      if (socket || manualClose) {
        return;
      }
      var config = await options.getConfig();
      if (!config.token) {
        return;
      }
      var target = 'ws://127.0.0.1:' + config.bridgePort + '/ws';
      socket = new WebSocket(target, constants.protocol || 'yuna-download-bridge.v1');
      socket.onopen = function () {
        reconnectDelay = constants.reconnectBaseMs || 2000;
        socket.send(
          JSON.stringify({ type: 'auth', token: config.token }),
        );
      };
      socket.onmessage = function (event) {
        var message = null;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        if (!message || typeof message.type !== 'string') {
          return;
        }
        if (message.type === 'authOk') {
          connected = true;
          if (options.onConnected) {
            options.onConnected(message);
          }
          return;
        }
        if (message.type === 'authError') {
          connected = false;
          if (options.onAuthError) {
            options.onAuthError(message.reason || 'invalid-token');
          }
          socket.close();
          return;
        }
        if (message.type === 'revoked') {
          connected = false;
          if (options.onRevoked) {
            options.onRevoked();
          }
          socket.close();
        }
      };
      socket.onclose = function () {
        connected = false;
        socket = null;
        if (!manualClose) {
          void scheduleReconnect();
        }
      };
      socket.onerror = function () {
        if (socket) {
          try {
            socket.close();
          } catch {
            socket = null;
          }
        }
      };
    }

    /**
     * 主动断开连接
     */
    function disconnect() {
      manualClose = true;
      connected = false;
      clearReconnect();
      if (socket) {
        try {
          socket.close();
        } catch {
          socket = null;
        }
      }
      socket = null;
    }

    /**
     * 重置手动关闭标记
     */
    function reset() {
      manualClose = false;
    }

    return {
      connect: connect,
      disconnect: disconnect,
      reset: reset,
      isConnected: function () {
        return connected;
      },
    };
  }

  global.YunaSocketClient = { createSocketClient: createSocketClient };
})(globalThis);
