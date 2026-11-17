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
    var pending = new Map();
    var sequence = 0;

    /**
     * 拒绝所有等待中的提交
     * @param {string} reason 原因
     */
    function rejectPending(reason) {
      pending.forEach(function (entry) {
        clearTimeout(entry.timer);
        entry.reject(new Error(reason || 'ws-unavailable'));
      });
      pending.clear();
    }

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
          rejectPending(message.reason || 'invalid-token');
          if (options.onAuthError) {
            options.onAuthError(message.reason || 'invalid-token');
          }
          socket.close();
          return;
        }
        if (message.type === 'revoked') {
          connected = false;
          rejectPending('token-revoked');
          if (options.onRevoked) {
            options.onRevoked();
          }
          socket.close();
          return;
        }
        if (message.type === 'reload') {
          // info 升级写入扩展文件后由 Yuna 触发：立即重载以加载新版本
          var api = global.chrome || global.browser;
          if (api && api.runtime && typeof api.runtime.reload === 'function') {
            api.runtime.reload();
          }
          return;
        }
        if (message.type === 'submitResult') {
          var entry = pending.get(message.requestId);
          if (!entry) {
            return;
          }
          pending.delete(message.requestId);
          clearTimeout(entry.timer);
          if (message.ok) {
            entry.resolve(message.result || {});
            return;
          }
          var error = new Error(message.message || message.reason || '提交失败');
          error.reason = message.reason || 'protocol';
          error.status = message.status;
          entry.reject(error);
        }
      };
      socket.onclose = function () {
        connected = false;
        socket = null;
        rejectPending('ws-unavailable');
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
      rejectPending('ws-unavailable');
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

    /**
     * 通过 WebSocket 提交下载
     * @param {object} payload 下载内容
     * @returns {Promise<object>} 提交结果
     */
    function submit(payload) {
      if (!connected || !socket) {
        var unavailable = new Error('ws-unavailable');
        unavailable.reason = 'ws-unavailable';
        return Promise.reject(unavailable);
      }
      var requestId = 'ws-submit-' + String(sequence += 1);
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () {
          pending.delete(requestId);
          reject(new Error('ws-timeout'));
        }, constants.nativeSubmitTimeoutMs || 15000);
        pending.set(requestId, { resolve: resolve, reject: reject, timer: timer });
        try {
          socket.send(JSON.stringify({
            type: 'submit',
            requestId: requestId,
            payload: payload,
          }));
        } catch (error) {
          clearTimeout(timer);
          pending.delete(requestId);
          reject(error);
        }
      });
    }

    return {
      connect: connect,
      disconnect: disconnect,
      reset: reset,
      submit: submit,
      isConnected: function () {
        return connected;
      },
    };
  }

  global.YunaSocketClient = { createSocketClient: createSocketClient };
})(globalThis);
