(function (global) {
  'use strict';
  var constants = global.YunaBridgeConstants || {};
  var handshakeFactory = global.YunaSocketHandshake || {};
  /** 关闭码：需要轮换密钥 */
  var CLOSE_REKEY = 4108;
  /** 关闭码：客户端被撤销 */
  var CLOSE_REVOKED = 4109;
  /** 判断配置是否可连接 */
  function canConnect(config) {
    return Boolean(config && config.token && config.clientId);
  }
  /** 创建本地桥 WebSocket 客户端 */
  function createSocketClient(options) {
    var socket = null;
    var session = null;
    var reconnectTimer = null;
    var reconnectDelay = constants.reconnectBaseMs || 2000;
    var manualClose = false;
    var fatal = false;
    var connected = false;
    var pending = new Map();
    var sequence = 0;
    /** 拒绝所有等待中的提交 */
    function rejectPending(reason) {
      pending.forEach(function (entry) {
        clearTimeout(entry.timer);
        entry.reject(new Error(reason || 'ws-unavailable'));
      });
      pending.clear();
    }
    /** 发送文本帧 */
    function sendText(frame) {
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(frame));
      }
    }
    /** 处理解密后的业务帧 */
    function handleMessage(message) {
      if (!message) {
        return;
      }
      if (message.type === 'reload') {
        var api = global.chrome || global.browser;
        if (api && api.runtime && typeof api.runtime.reload === 'function') {
          api.runtime.reload();
        }
        return;
      }
      if (message.type !== 'submitResult') {
        return;
      }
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
    /** 停止并标记致命错误 */
    function failAuth(reason) {
      fatal = true;
      if (options.onAuthError) {
        options.onAuthError(reason);
      }
      if (socket) {
        socket.close();
      }
    }
    /** 清理重连定时器 */
    function clearReconnect() {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    }
    /** 安排重连 */
    async function scheduleReconnect() {
      if (manualClose || fatal || reconnectTimer) {
        return;
      }
      var config = await options.getConfig();
      if (!canConnect(config)) {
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
    /** 建立连接 */
    async function connect() {
      if (socket || manualClose || fatal) {
        return;
      }
      var config = await options.getConfig();
      if (!canConnect(config)) {
        return;
      }
      var target = 'ws://127.0.0.1:' + config.bridgePort + '/ws';
      session = handshakeFactory.createSession({
        config: config,
        browser: options.browser,
        origin: options.origin,
        extensionId: options.extensionId,
        sendText: sendText,
      });
      socket = new WebSocket(
        target,
        constants.protocol || 'yuna-download-bridge.v2',
      );
      socket.binaryType = 'arraybuffer';
      socket.onopen = function () {
        sendText({
          type: 'secureHello',
          protocolVersion: 2,
          clientId: config.clientId,
        });
      };
      socket.onmessage = function (event) {
        if (typeof event.data === 'string') {
          var frame = null;
          try {
            frame = JSON.parse(event.data);
          } catch {
            return;
          }
          session
            .handle(frame)
            .then(function (result) {
              if (result.error) {
                failAuth(result.error);
                return;
              }
              if (result.authenticated) {
                connected = true;
                reconnectDelay = constants.reconnectBaseMs || 2000;
                if (options.onConnected) {
                  options.onConnected({ protocolVersion: 2 });
                }
              }
            })
            .catch(function () {
              socket.close();
            });
          return;
        }
        session
          .open(new Uint8Array(event.data))
          .then(handleMessage)
          .catch(function () {
            socket.close();
          });
      };
      socket.onclose = function (event) {
        connected = false;
        socket = null;
        rejectPending(
          event.code === CLOSE_REVOKED ? 'token-revoked' : 'ws-unavailable',
        );
        if (event.code === CLOSE_REVOKED) {
          fatal = true;
          if (options.onRevoked) {
            options.onRevoked();
          }
          return;
        }
        if (event.code === CLOSE_REKEY) {
          reconnectDelay = constants.reconnectBaseMs || 2000;
        }
        if (!manualClose && !fatal) {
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
    /** 主动断开连接 */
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
    /** 重置关闭与失败标记 */
    function reset() {
      manualClose = false;
      fatal = false;
    }
    /** 通过 WebSocket 提交下载 */
    function submit(payload) {
      if (!connected || !socket || !session) {
        var unavailable = new Error('ws-unavailable');
        unavailable.reason = 'ws-unavailable';
        return Promise.reject(unavailable);
      }
      var requestId = 'ws-submit-' + String((sequence += 1));
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () {
          pending.delete(requestId);
          reject(new Error('ws-timeout'));
        }, constants.nativeSubmitTimeoutMs || 15000);
        pending.set(requestId, {
          resolve: resolve,
          reject: reject,
          timer: timer,
        });
        session
          .seal({ type: 'submit', requestId: requestId, payload: payload })
          .then(function (sealed) {
            if (socket && socket.readyState === WebSocket.OPEN) {
              socket.send(sealed);
            }
          })
          .catch(function (error) {
            clearTimeout(timer);
            pending.delete(requestId);
            reject(error);
          });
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
