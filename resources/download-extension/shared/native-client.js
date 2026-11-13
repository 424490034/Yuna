(function (global) {
  'use strict';

  var constants = global.YunaBridgeConstants || {};

  /**
   * 创建原生消息客户端
   * @param {object} options 配置
   * @returns {object} 客户端
   */
  function createNativeClient(options) {
    var api = options.api;
    var port = null;
    var pending = new Map();
    var sequence = 0;
    var status = {
      available: false,
      bridgeAvailable: false,
      authenticated: false,
      lastError: '',
      checkedAt: 0,
    };

    /**
     * 更新状态
     * @param {object} patch 状态片段
     */
    function patchStatus(patch) {
      status = Object.assign({}, status, patch, { checkedAt: Date.now() });
      if (options.onStatus) {
        options.onStatus(getStatus());
      }
    }

    /**
     * 读取状态快照
     * @returns {object} 状态
     */
    function getStatus() {
      return {
        available: status.available,
        bridgeAvailable: status.bridgeAvailable,
        authenticated: status.authenticated,
        lastError: status.lastError,
        checkedAt: status.checkedAt,
      };
    }

    /**
     * 清理连接与等待项
     * @param {string} reason 原因
     */
    function reset(reason) {
      pending.forEach(function (entry) {
        clearTimeout(entry.timer);
        entry.reject(new Error(reason || 'native-unavailable'));
      });
      pending.clear();
      if (port) {
        try {
          port.disconnect();
        } catch {
          // 端口已断开时忽略
        }
      }
      port = null;
    }

    /**
     * 建立原生消息连接
     * @returns {object|null} 端口
     */
    function connect() {
      if (port) {
        return port;
      }
      if (!api.runtime || typeof api.runtime.connectNative !== 'function') {
        patchStatus({ available: false, lastError: 'native-unsupported' });
        return null;
      }
      try {
        port = api.runtime.connectNative(options.hostName);
      } catch (error) {
        patchStatus({
          available: false,
          lastError: error && error.message ? error.message : 'native-unavailable',
        });
        return null;
      }
      port.onMessage.addListener(function (message) {
        if (!message || typeof message.type !== 'string') {
          return;
        }
        if (message.type === 'pong' || message.type === 'submit.result') {
          var entry = pending.get(message.requestId || '');
          if (!entry && message.type === 'pong') {
            entry = pending.get('ping');
          }
          if (!entry) {
            return;
          }
          pending.delete(message.requestId || 'ping');
          clearTimeout(entry.timer);
          if (message.type === 'pong' && message.reason === 'version-mismatch') {
            patchStatus({
              available: false,
              lastError: 'version-mismatch',
              bridgeAvailable: false,
              authenticated: false,
            });
            entry.reject(new Error('version-mismatch'));
            return;
          }
          entry.resolve(message);
          return;
        }
        if (message.type === 'error') {
          patchStatus({ lastError: message.code || 'native-error' });
          pending.forEach(function (item) {
            clearTimeout(item.timer);
            item.reject(new Error(message.code || 'native-error'));
          });
          pending.clear();
        }
      });
      port.onDisconnect.addListener(function () {
        var error = null;
        try {
          error = api.runtime.lastError;
        } catch {
          error = null;
        }
        pending.forEach(function (item) {
          clearTimeout(item.timer);
          item.reject(new Error(error && error.message ? error.message : 'native-disconnected'));
        });
        pending.clear();
        port = null;
        patchStatus({
          available: false,
          bridgeAvailable: false,
          authenticated: false,
          lastError: error && error.message ? error.message : 'native-disconnected',
        });
      });
      return port;
    }

    /**
     * 发送原生消息
     * @param {object} message 消息
     * @param {string} key 等待键
     * @param {number} timeoutMs 超时
     * @returns {Promise<object>} 响应
     */
    function send(message, key, timeoutMs) {
      var current = connect();
      if (!current) {
        return Promise.reject(new Error('native-unavailable'));
      }
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () {
          pending.delete(key);
          reset('native-timeout');
          reject(new Error('native-timeout'));
        }, timeoutMs);
        pending.set(key, { resolve: resolve, reject: reject, timer: timer });
        try {
          current.postMessage(message);
        } catch (error) {
          clearTimeout(timer);
          pending.delete(key);
          reset('native-unavailable');
          reject(error);
        }
      });
    }

    /**
     * 探活原生通道
     * @param {object} config 扩展配置
     * @returns {Promise<object>} 状态
     */
    async function ping(config) {
      var message = {
        type: 'ping',
        protocolVersion: options.protocolVersion,
        origin: options.origin,
        token: config && config.token ? config.token : undefined,
        bridgePort: config && config.bridgePort ? config.bridgePort : undefined,
      };
      try {
        var response = await send(
          message,
          'ping',
          constants.nativePingTimeoutMs || 2500,
        );
        patchStatus({
          available: response.ok !== false,
          bridgeAvailable: Boolean(response.bridgeAvailable),
          authenticated: Boolean(response.authenticated),
          lastError: response.ok === false ? response.reason || 'native-error' : '',
        });
        return getStatus();
      } catch (error) {
        patchStatus({
          available: false,
          bridgeAvailable: false,
          authenticated: false,
          lastError: error && error.message ? error.message : 'native-unavailable',
        });
        return getStatus();
      }
    }

    /**
     * 通过原生通道提交下载
     * @param {object} config 扩展配置
     * @param {object} payload 下载内容
     * @returns {Promise<object>} 提交结果
     */
    async function submit(config, payload) {
      var requestId = 'submit-' + String(sequence += 1);
      var response = await send(
        {
          type: 'submit',
          requestId: requestId,
          origin: options.origin,
          protocolVersion: options.protocolVersion,
          token: config.token,
          bridgePort: config.bridgePort,
          payload: payload,
        },
        requestId,
        constants.nativeSubmitTimeoutMs || 15000,
      );
      if (response.ok) {
        patchStatus({ available: true, bridgeAvailable: true });
        return response.result || {};
      }
      patchStatus({ lastError: response.reason || 'native-submit-failed' });
      var error = new Error(response.message || response.reason || 'native-submit-failed');
      error.reason = response.reason || 'native-submit-failed';
      error.status = response.status;
      throw error;
    }

    return {
      connect: connect,
      ping: ping,
      submit: submit,
      reset: reset,
      getStatus: getStatus,
      isAvailable: function () {
        return status.available;
      },
    };
  }

  global.YunaNativeClient = { createNativeClient: createNativeClient };
})(globalThis);
