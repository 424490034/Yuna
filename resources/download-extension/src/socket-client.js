(function (global) {
  'use strict';
  var constants = global.YunaBridgeConstants || {};
  var handshakeFactory = global.YunaSocketHandshake || {};
  /** 关闭码：需要轮换密钥 */
  var CLOSE_REKEY = 4108;
  /** 关闭码：客户端被撤销 */
  var CLOSE_REVOKED = 4109;
  /** 凭据类失败：立即停止重连并提示重新配对 */
  var TERMINAL_REASONS = [
    'invalid-token',
    'token-revoked',
    'origin-rejected',
    'credentials-rejected',
    'authentication-failed',
    'client-revoked',
    'confirmation-failed',
    'handshake-missing',
  ];
  /** 凭据类关闭码（与服务端 WS_CLOSE_CODES 对齐） */
  var TERMINAL_CLOSE_CODES = [4103, 4104, 4105, 4109];
  /** 版本/子协议不匹配关闭码 */
  var MISMATCH_CLOSE_CODES = [4107, 4110];
  /** 关闭码到失败原因的映射 */
  var CLOSE_REASON_BY_CODE = {
    4103: 'origin-rejected',
    4104: 'credentials-rejected',
    4105: 'authentication-failed',
    4109: 'client-revoked',
  };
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
    /** 是否正在探测端口/建连（防止心跳并发重复建连） */
    var connecting = false;
    /** 最近使用的桥端口（探测结果） */
    var port = null;
    /** 最近错误码（供兜底报错与弹窗诊断） */
    var lastError = '';
    /** 最近关闭码 */
    var lastCloseCode = 0;
    /** 服务端子协议与 v2 不匹配 */
    var protocolMismatch = false;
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
      lastError = reason;
      if (options.onAuthError) {
        options.onAuthError(reason);
      }
      if (socket) {
        socket.close();
      }
    }
    /**
     * 解析真实桥端口
     * info 连接前探测，端口漂移（17832 被占换端口）时自愈；
     * info 注入 findPort 优先，缺省回落全局 bridge-api，再退回配置端口
     * @param {object} config 扩展配置
     * @returns {Promise<number|null>} 端口
     */
    function resolveBridgePort(config) {
      if (typeof options.findPort === 'function') {
        return Promise.resolve()
          .then(function () {
            return options.findPort(config);
          })
          .catch(function () {
            return null;
          });
      }
      var api = global.YunaBridgeApi;
      if (api && typeof api.findBridgePort === 'function') {
        return Promise.resolve()
          .then(function () {
            return api.findBridgePort(config);
          })
          .catch(function () {
            return null;
          });
      }
      return Promise.resolve(config && config.bridgePort ? config.bridgePort : null);
    }
    /**
     * 分级处理握手失败
     * info 凭据类失败立即终止并提示重新配对；其余按退避重连
     * @param {string} reason 失败原因
     */
    function handleHandshakeFailure(reason) {
      lastError = reason || 'handshake-failed';
      if (TERMINAL_REASONS.indexOf(lastError) >= 0) {
        failAuth(lastError);
        return;
      }
      if (socket) {
        try {
          socket.close();
        } catch {
          socket = null;
        }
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
      if (socket || connecting || manualClose || fatal) {
        return;
      }
      connecting = true;
      try {
        var config = await options.getConfig();
        if (!canConnect(config)) {
          return;
        }
        // info 连接前探测真实端口：桥端口漂移时回写配置并连接新端口
        var discovered = await resolveBridgePort(config);
        if (!discovered) {
          lastError = 'bridge-unavailable';
          void scheduleReconnect();
          return;
        }
        port = Number(discovered);
        if (port !== Number(config.bridgePort) && options.onPortDiscovered) {
          options.onPortDiscovered(port);
        }
        // info 探测期间状态可能变化（配对/撤销/断开），二次校验后再建连
        if (socket || manualClose || fatal) {
          return;
        }
        var subprotocol = constants.protocol || 'yuna-download-bridge.v2';
        var target = 'ws://127.0.0.1:' + port + '/ws';
        session = handshakeFactory.createSession({
          config: config,
          browser: options.browser,
          origin: options.origin,
          extensionId: options.extensionId,
          sendText: sendText,
        });
        socket = new WebSocket(target, subprotocol);
        socket.binaryType = 'arraybuffer';
        socket.onopen = function () {
          if (!socket) {
            return;
          }
          // info 服务端未回显 v2 子协议视为版本不匹配：不发握手、不回退明文
          if (socket.protocol !== subprotocol) {
            protocolMismatch = true;
            lastError = 'protocol-mismatch';
            try {
              socket.close();
            } catch {
              socket = null;
            }
            return;
          }
          protocolMismatch = false;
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
                  handleHandshakeFailure(result.error);
                  return;
                }
                if (result.authenticated) {
                  connected = true;
                  lastError = '';
                  reconnectDelay = constants.reconnectBaseMs || 2000;
                  if (options.onConnected) {
                    options.onConnected({ protocolVersion: 2 });
                  }
                }
              })
              .catch(function () {
                if (socket) {
                  try {
                    socket.close();
                  } catch {
                    socket = null;
                  }
                }
              });
            return;
          }
          session
            .open(new Uint8Array(event.data))
            .then(handleMessage)
            .catch(function () {
              if (socket) {
                try {
                  socket.close();
                } catch {
                  socket = null;
                }
              }
            });
        };
        socket.onclose = function (event) {
          connected = false;
          socket = null;
          lastCloseCode = event.code || 0;
          rejectPending(
            event.code === CLOSE_REVOKED ? 'token-revoked' : 'ws-unavailable',
          );
          // info 凭据类失败已终止，忽略后续关闭事件，避免重复回调
          if (fatal) {
            return;
          }
          if (event.code === CLOSE_REVOKED) {
            fatal = true;
            lastError = 'client-revoked';
            if (options.onRevoked) {
              options.onRevoked();
            }
            return;
          }
          if (TERMINAL_CLOSE_CODES.indexOf(event.code) >= 0) {
            failAuth(CLOSE_REASON_BY_CODE[event.code] || 'credentials-rejected');
            return;
          }
          if (MISMATCH_CLOSE_CODES.indexOf(event.code) >= 0) {
            protocolMismatch = true;
            lastError =
              event.code === 4107
                ? 'legacy-protocol-rejected'
                : 'unsupported-protocol-version';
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
      } finally {
        connecting = false;
      }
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
    /** 重置关闭与失败标记（重新配对时清空诊断） */
    function reset() {
      manualClose = false;
      fatal = false;
      lastError = '';
      lastCloseCode = 0;
      protocolMismatch = false;
    }
    /** 读取连接诊断（供提交兜底报错与弹窗展示） */
    function getStatus() {
      return {
        connected: connected,
        port: port,
        lastError: lastError,
        lastCloseCode: lastCloseCode,
        protocolMismatch: protocolMismatch,
        fatal: fatal,
      };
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
      getStatus: getStatus,
    };
  }
  global.YunaSocketClient = { createSocketClient: createSocketClient };
})(globalThis);
