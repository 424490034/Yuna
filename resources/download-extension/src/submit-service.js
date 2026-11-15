(function (global) {
  'use strict';

  /** 无需回退的失败原因 */
  var TERMINAL_REASONS = [
    'invalid-token',
    'token-revoked',
    'origin-rejected',
    'private-url',
    'invalid-url',
    'media-protected',
    'media-unsupported',
    'rate-limited',
    'protocol',
  ];

  /**
   * 创建统一下载提交服务
   * @param {object} options 依赖
   * @returns {object} 提交服务
   */
  function createSubmitService(options) {
    var api = options.api;
    var bridgeApi = options.bridgeApi;
    var nativeClient = options.nativeClient;
    var socketClient = options.socketClient;
    var remoteClient = options.remoteClient;

    /** 判断提交结果是否未知 */
    function isUnknownResult(error) {
      var message = String((error && error.message) || '');
      return (
        message === 'native-timeout' ||
        message === 'remote-timeout' ||
        message === 'ws-timeout' ||
        message.indexOf('timed out') >= 0 ||
        message.indexOf('timeout') >= 0
      );
    }

    /** 构造未知结果 */
    function unknownResult(error) {
      return {
        ok: false,
        unknown: true,
        reason: (error && error.reason) || 'result-unknown',
        message: (error && error.message) || '提交结果未知，请检查任务列表',
      };
    }

    /**
     * 读取当前地址的 Cookie
     * @param {string} url 下载地址
     * @returns {Promise<Array<object>>} Cookie 列表
     */
    async function readCookies(url) {
      try {
        var parsed = new URL(url);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return [];
        }
        if (!api.cookies) {
          return [];
        }
        var cookies = await api.cookies.getAll({ url: url });
        return cookies.slice(0, 100).map(function (cookie) {
          return { name: cookie.name, value: cookie.value };
        });
      } catch {
        return [];
      }
    }

    /**
     * 清理失效令牌
     */
    async function clearToken() {
      if (options.clearToken) {
        await options.clearToken();
      } else {
        await api.storage.local.set({ token: '', clientId: '' });
      }
      if (options.onAuthFailure) {
        options.onAuthFailure();
      }
    }

    /**
     * 通过本机回环桥提交
     * @param {object} config 扩展配置
     * @param {object} payload 下载内容
     * @returns {Promise<object>} 提交结果
     */
    async function submitViaBridge(config, payload) {
      var result = await bridgeApi.submitDownload(config, payload);
      options.setBadge('↓');
      await api.storage.local.set({ lastError: '' });
      return { ok: true, taskId: result.taskId, transport: 'bridge' };
    }

    /**
     * 提交下载，优先原生通道
     * @param {object} payload 下载内容
     * @returns {Promise<object>} 提交结果
     */
    async function submitPayload(payload) {
      var config = await options.readConfig();
      if (config.remoteUrl && remoteClient && remoteClient.isConnected()) {
        try {
          var remoteResult = await remoteClient.submit(payload);
          options.setBadge('✓');
          await api.storage.local.set({ lastError: '' });
          return {
            ok: true,
            taskId: remoteResult.taskId,
            transport: 'remote',
          };
        } catch (remoteError) {
          var remoteReason = remoteError.reason || 'remote-unavailable';
          if (isUnknownResult(remoteError)) {
            await options.rememberError(remoteReason, remoteError.message);
            return unknownResult(remoteError);
          }
          if (TERMINAL_REASONS.indexOf(remoteReason) >= 0) {
            await options.rememberError(remoteReason, remoteError.message);
            return {
              ok: false,
              reason: remoteReason,
              message: remoteError.message,
            };
          }
        }
      }
      if (!config.token) {
        return {
          ok: false,
          reason: 'invalid-token',
          message: '尚未完成配对',
        };
      }
      var nativeStatus = nativeClient ? nativeClient.getStatus() : null;
      if (
        config.preferNative !== false &&
        nativeClient &&
        nativeStatus.lastError !== 'version-mismatch'
      ) {
        try {
          var nativeResult = await nativeClient.submit(config, payload);
          options.setBadge('↓');
          await api.storage.local.set({ lastError: '' });
          return {
            ok: true,
            taskId: nativeResult.taskId,
            transport: 'native',
          };
        } catch (nativeError) {
          var reason = nativeError.reason || 'native-unavailable';
          if (isUnknownResult(nativeError)) {
            await options.rememberError(reason, nativeError.message);
            return unknownResult(nativeError);
          }
          if (reason === 'invalid-token' || reason === 'token-revoked') {
            await clearToken();
            await options.rememberError(reason, nativeError.message);
            return { ok: false, reason: reason, message: nativeError.message };
          }
          if (TERMINAL_REASONS.indexOf(reason) >= 0) {
            await options.rememberError(reason, nativeError.message);
            return { ok: false, reason: reason, message: nativeError.message };
          }
        }
      }
      if (socketClient && socketClient.isConnected()) {
        try {
          var wsResult = await socketClient.submit(payload);
          options.setBadge('↓');
          await api.storage.local.set({ lastError: '' });
          return {
            ok: true,
            taskId: wsResult.taskId,
            transport: 'ws',
          };
        } catch (wsError) {
          var wsReason = wsError.reason || 'ws-unavailable';
          if (isUnknownResult(wsError)) {
            await options.rememberError(wsReason, wsError.message);
            return unknownResult(wsError);
          }
          if (wsReason === 'invalid-token' || wsReason === 'token-revoked') {
            await clearToken();
            await options.rememberError(wsReason, wsError.message);
            return { ok: false, reason: wsReason, message: wsError.message };
          }
          if (TERMINAL_REASONS.indexOf(wsReason) >= 0) {
            await options.rememberError(wsReason, wsError.message);
            return { ok: false, reason: wsReason, message: wsError.message };
          }
        }
      }
      try {
        return await submitViaBridge(config, payload);
      } catch (error) {
        if (error.status === 401) {
          await clearToken();
        }
        await options.rememberError(error.reason, error.message);
        if (isUnknownResult(error)) {
          return unknownResult(error);
        }
        return { ok: false, reason: error.reason, message: error.message };
      }
    }

    return {
      readCookies: readCookies,
      submitPayload: submitPayload,
    };
  }

  global.YunaSubmitService = { createSubmitService: createSubmitService };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = global.YunaSubmitService;
  }
})(globalThis);
