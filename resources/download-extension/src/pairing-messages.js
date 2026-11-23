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
    var remoteClient = options.remoteClient;

    /**
     * 重置并探活原生通道
     * @param {object} config 扩展配置
     * @returns {Promise<object>} 原生状态
     */
    async function refreshNative(config) {
      options.nativeClient.reset('');
      return options.nativeClient.ping(config || {});
    }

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
        // info 端口非法时立即报错：静默忽略会让配对打到旧端口/错误实例，
        // info 只留下「会话不可提交」这类难以定位的下游错误
        if (!policy.isValidPort(port)) {
          return {
            ok: false,
            reason: 'invalid-port',
            message: '本地桥端口无效，请填写 1-65535 之间的端口',
          };
        }
        config.bridgePort = port;
        await api.storage.local.set({ bridgePort: port });
        try {
          var exchangeBrowser = options.detectBrowser();
          var exchangeOrigin = api.runtime.getURL('').replace(/\/$/, '');
          var paired = await bridgeApi.pairWithBridge({
            config: config,
            code: normalized,
            browser: exchangeBrowser,
            extensionId:
              exchangeBrowser === 'firefox'
                ? new URL(exchangeOrigin).host
                : api.runtime.id,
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
          await refreshNative(await options.readConfig());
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
      if (message.type === 'remote-pair') {
        var remoteUrl = String(message.remoteUrl || '').trim();
        var remoteCode = String(message.code || '').trim();
        if (!/^(https?|wss?):\/\//.test(remoteUrl)) {
          return {
            ok: false,
            reason: 'invalid-remote-url',
            message: '远程地址必须是 http(s) 或 ws(s) URL',
          };
        }
        if (!policy.normalizePairingCode(remoteCode)) {
          return {
            ok: false,
            reason: 'invalid-code',
            message: '配对码格式不正确',
          };
        }
        await options.saveConfig({
          remoteUrl: remoteUrl,
          remotePairingCode: remoteCode,
          remoteCredential: null,
          remoteInstanceId: '',
        });
        remoteClient.disconnect();
        await remoteClient.connect();
        if (!remoteClient.isConnected()) {
          return {
            ok: false,
            reason: 'remote-pair-failed',
            message: '远程配对失败，请检查地址、配对码与证书',
          };
        }
        return { ok: true };
      }
      if (message.type === 'remote-forget') {
        remoteClient.disconnect();
        await options.saveConfig({
          remoteCredential: null,
          remotePairingCode: '',
          remoteInstanceId: '',
        });
        return { ok: true };
      }
      if (message.type === 'forget') {
        options.socketClient.disconnect();
        options.nativeClient.reset('');
        remoteClient.disconnect();
        await options.saveConfig({
          token: '',
          clientId: '',
          remoteCredential: null,
          remotePairingCode: '',
          remoteInstanceId: '',
          lastError: '',
        });
        options.setBadge('');
        return { ok: true };
      }
      if (message.type === 'settings') {
        var patch = {};
        if (message.takeover && typeof message.takeover === 'object') {
          var savedTakeover = await options.saveTakeoverConfig(
            message.takeover,
          );
          patch.autoIntercept = savedTakeover.enabled;
        }
        if (typeof message.autoIntercept === 'boolean') {
          patch.autoIntercept = message.autoIntercept;
        }
        if (typeof message.mediaAutoDetect === 'boolean') {
          patch.mediaAutoDetect = message.mediaAutoDetect;
        }
        if (typeof message.preferNative === 'boolean') {
          patch.preferNative = message.preferNative;
        }
        if (typeof message.allowPrivate === 'boolean') {
          patch.allowPrivate = message.allowPrivate;
        }
        if (typeof message.remoteUrl === 'string') {
          patch.remoteUrl = message.remoteUrl.trim();
        }
        var nextPort = Number(message.bridgePort);
        if (policy.isValidPort(nextPort)) {
          patch.bridgePort = nextPort;
        }
        var saved = await options.saveConfig(patch);
        options.socketClient.disconnect();
        options.socketClient.reset();
        void options.socketClient.connect();
        await refreshNative(saved);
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
        var nativeStatus = await refreshNative(current);
        var takeover = await options.getTakeoverConfig();
        return {
          ok: true,
          config: {
            bridgePort: current.bridgePort,
            autoIntercept: takeover.enabled,
            takeover: takeover,
            mediaAutoDetect: current.mediaAutoDetect,
            preferNative: current.preferNative,
            allowPrivate: current.allowPrivate,
            paired: Boolean(current.token),
            clientId: current.clientId,
            lastError: current.lastError,
            extensionId: api.runtime.id,
            browser: options.detectBrowser(),
            connected: options.socketClient.isConnected(),
            // info 透出 WS 诊断（端口/最近错误/关闭码/协议不匹配），供弹窗展示
            socket:
              typeof options.socketClient.getStatus === 'function'
                ? options.socketClient.getStatus()
                : null,
            remoteUrl: current.remoteUrl || '',
            remoteCredential: current.remoteCredential || null,
            remoteInstanceId: current.remoteInstanceId || '',
            remoteConnected: remoteClient.isConnected(),
          },
          native: nativeStatus,
          health: health,
        };
      }
      return { ok: false, reason: 'protocol' };
    };
  }

  global.YunaPairingMessages = { createMessageHandler: createMessageHandler };
})(globalThis);
