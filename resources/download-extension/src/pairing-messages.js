(function (global) {
  'use strict';

  /**
   * 创建扩展消息处理器
   * @param {object} options 依赖
   * @returns {Function} 处理器
   */
  function createMessageHandler(options) {
    var api = options.api;
    var policy = options.policy;
    var bridgeApi = options.bridgeApi;

    /** 处理扩展消息 */
    return async function handleMessage(message) {
      if (!message || typeof message.type !== 'string') {
        return { ok: false, reason: 'protocol' };
      }
      if (message.type === 'pair') {
        var normalized = policy.normalizePairingCode(message.code);
        if (!normalized) {
          return {
            ok: false,
            reason: 'invalid-code',
            message: '配对码格式不正确',
          };
        }
        var config = await options.readConfig();
        var port = Number(message.port);
        if (policy.isValidPort(port)) {
          config.bridgePort = port;
          await api.storage.local.set({ bridgePort: port });
        }
        try {
          var paired = await bridgeApi.pairWithBridge({
            config: config,
            code: normalized,
            browser: options.detectBrowser(),
            extensionId: api.runtime.id,
            installationId: config.installationId,
          });
          await options.saveConfig({
            token: paired.token,
            clientId: paired.clientId,
            bridgePort: paired.bridgePort,
            lastError: '',
          });
          options.socketClient.reset();
          options.socketClient.disconnect();
          options.socketClient.reset();
          void options.socketClient.connect();
          return { ok: true, port: paired.bridgePort };
        } catch (error) {
          await options.rememberError(error.reason, error.message);
          return {
            ok: false,
            reason: error.reason,
            message: error.message,
          };
        }
      }
      if (message.type === 'forget') {
        options.socketClient.disconnect();
        await options.saveConfig({ token: '', clientId: '', lastError: '' });
        options.setBadge('');
        return { ok: true };
      }
      if (message.type === 'settings') {
        var patch = {};
        if (typeof message.autoIntercept === 'boolean') {
          patch.autoIntercept = message.autoIntercept;
        }
        if (typeof message.allowPrivate === 'boolean') {
          patch.allowPrivate = message.allowPrivate;
        }
        var nextPort = Number(message.bridgePort);
        if (policy.isValidPort(nextPort)) {
          patch.bridgePort = nextPort;
        }
        await options.saveConfig(patch);
        options.socketClient.disconnect();
        options.socketClient.reset();
        void options.socketClient.connect();
        return { ok: true };
      }
      if (message.type === 'state') {
        var current = await options.readConfig();
        var health = null;
        if (current.token) {
          try {
            health = await bridgeApi.fetchHealth(current);
          } catch (error) {
            health = null;
            if (error.status === 401) {
              await options.saveConfig({
                token: '',
                clientId: '',
                lastError: '配对令牌已失效，请重新配对',
              });
              current.token = '';
              current.clientId = '';
            }
          }
        }
        return {
          ok: true,
          config: {
            bridgePort: current.bridgePort,
            autoIntercept: current.autoIntercept,
            allowPrivate: current.allowPrivate,
            paired: Boolean(current.token),
            clientId: current.clientId,
            lastError: current.lastError,
            extensionId: api.runtime.id,
            browser: options.detectBrowser(),
            connected: options.socketClient.isConnected(),
          },
          health: health,
        };
      }
      return { ok: false, reason: 'protocol' };
    };
  }

  global.YunaPairingMessages = { createMessageHandler: createMessageHandler };
})(globalThis);
