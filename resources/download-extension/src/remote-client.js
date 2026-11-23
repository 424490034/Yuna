(function (global) {
  'use strict';

  var secure = global.YunaSecureBridge || {};
  var PROTOCOL_VERSION = 1;
  var SUBPROTOCOL = 'yuna-bridge.v1';

  /**
   * 判断远端地址是否可用
   * @param {string} value 地址
   * @returns {boolean} 是否可用
   */
  function isRemoteUrl(value) {
    return typeof value === 'string' && /^(https?|wss?):\/\//.test(value);
  }

  /**
   * 解析远端地址为 HTTP 与 WebSocket 基地址
   * @param {string} value 远端地址
   * @returns {{httpBase: string, wsBase: string, secure: boolean}} 地址信息
   */
  function parseRemote(value) {
    var url = new URL(value);
    var secureTransport = url.protocol === 'https:' || url.protocol === 'wss:';
    var host = url.host;
    return {
      httpBase: (secureTransport ? 'https://' : 'http://') + host,
      wsBase: (secureTransport ? 'wss://' : 'ws://') + host,
      secure: secureTransport,
    };
  }

  /**
   * 检测浏览器类型
   * @returns {string} 浏览器类型
   */
  function detectBrowser() {
    return /Firefox\//.test(navigator.userAgent || '') ? 'firefox' : 'chromium';
  }

  /**
   * 生成浏览器扩展 Origin
   * @param {object} api 扩展 API
   * @returns {string} Origin
   */
  function extensionOrigin(api) {
    return api.runtime.getURL('').replace(/\/$/, '');
  }

  /**
   * 常量时间比较
   * @param {Uint8Array} left 左值
   * @param {Uint8Array} right 右值
   * @returns {boolean} 是否一致
   */
  function bytesEqual(left, right) {
    if (!left || !right || left.length !== right.length) {
      return false;
    }
    var diff = 0;
    for (var i = 0; i < left.length; i += 1) {
      diff |= left[i] ^ right[i];
    }
    return diff === 0;
  }

  /**
   * 创建远端安全桥客户端
   * @param {object} options 选项
   * @returns {object} 客户端
   */
  function createRemoteClient(options) {
    var api = options.api;
    var socket = null;
    var sealer = null;
    var opener = null;
    var connected = false;
    var pending = new Map();
    var sequence = 0;
    var manualClose = false;
    var reconnectTimer = null;
    var reconnectDelay = options.reconnectBaseMs || 2000;
    var finishPair = null;

    /**
     * 清理待处理请求
     * @param {string} reason 原因
     */
    function rejectPending(reason) {
      pending.forEach(function (entry) {
        clearTimeout(entry.timer);
        entry.reject(new Error(reason || 'remote-unavailable'));
      });
      pending.clear();
    }

    /**
     * 发送文本帧
     * @param {object} frame 帧对象
     */
    function sendText(frame) {
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(frame));
      }
    }

    /**
     * 发送加密帧
     * @param {object} frame 帧对象
     * @returns {Promise<void>} 发送完成
     */
    async function sendSecure(frame) {
      if (!sealer) {
        throw new Error('remote-channel-unavailable');
      }
      var plaintext = new TextEncoder().encode(JSON.stringify(frame));
      var sealed = await sealer.seal(plaintext);
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(sealed);
      }
    }

    /**
     * 读取请求 nonce
     * @param {object} remote 地址信息
     * @returns {Promise<string>} nonce
     */
    async function fetchNonce(remote) {
      var response = await fetch(remote.httpBase + '/bridge/nonce', {
        method: 'POST',
        headers: { 'x-yuna-bridge': '1' },
      });
      if (!response.ok) {
        throw new Error('bridge-nonce-failed');
      }
      var body = await response.json();
      return String(body.nonce || '');
    }

    /**
     * 等待二进制响应
     * @param {object} frame 响应帧
     */
    async function handleSecureFrame(frame) {
      var plaintext = await opener.open(new Uint8Array(frame));
      var body = JSON.parse(new TextDecoder().decode(plaintext));
      if (body.type === 'credentialOffer') {
        await saveCredential(body);
        await sendSecure({
          type: 'credentialAck',
          credentialId: body.credentialId,
        });
        if (finishPair) {
          finishPair();
          finishPair = null;
        }
        return;
      }
      if (body.type === 'credentialCommitted') {
        socket.close();
        return;
      }
      if (body.type === 'response') {
        var entry = pending.get(body.id);
        if (!entry) {
          return;
        }
        pending.delete(body.id);
        clearTimeout(entry.timer);
        if (body.error) {
          var error = new Error(body.error.message || 'remote-request-failed');
          error.reason = body.error.data && body.error.data.appCode;
          entry.reject(error);
          return;
        }
        entry.resolve(body.result);
      }
    }

    /**
     * 保存配对凭据
     * @param {object} offer 凭据
     * @returns {Promise<void>} 保存完成
     */
    async function saveCredential(offer) {
      await api.storage.local.set({
        remoteCredential: {
          credentialId: offer.credentialId,
          mutualKey: offer.mutualKey,
        },
        remotePairingCode: '',
      });
    }

    /**
     * 建立配对通道
     * @param {object} config 扩展配置
     * @param {object} remote 地址信息
     * @returns {Promise<void>} 配对完成
     */
    async function pair(config, remote) {
      var normalized = secure.normalizePairingCode(
        config.remotePairingCode || '',
      );
      if (!normalized) {
        throw new Error('pairing-code-invalid');
      }
      var nonce = await fetchNonce(remote);
      var browser = detectBrowser();
      var origin = extensionOrigin(api);
      // Firefox 来源为随机 UUID，声明 ID 必须与来源主机一致
      var extensionId =
        browser === 'firefox' ? new URL(origin).host : api.runtime.id;
      var installationId = config.installationId;
      var target = remote.wsBase + '/bridge/pair?nonce=' + encodeURIComponent(nonce);
      socket = new WebSocket(target, SUBPROTOCOL);
      socket.binaryType = 'arraybuffer';
      var group = secure.EDWARDS25519_GROUP;
      var w = secure.deriveW(normalized, nonce, group.order);
      var x = secure.drawScalar(group.order, secure.randomBytes);
      var pA = secure.computePublicA(w, x);
      var aId = secure.buildAId({
        browser,
        verifiedOrigin: origin,
        extensionId,
        clientInstallationId: installationId,
      });
      var bId = '';
      var aad = secure.buildAad({
        protocolVersion: PROTOCOL_VERSION,
        pairNonce: nonce,
        bindingKey: null,
        digest: null,
      });
      var cB = null;
      var pairKeys = null;
      var accepted = false;
      var pairInstanceId = '';
      var pairDone = new Promise(function (resolve, reject) {
        finishPair = resolve;
        socket.onopen = function () {
          sendText({
            type: 'pairHello',
            protocolVersion: PROTOCOL_VERSION,
            browser,
            claimedExtensionId: extensionId,
            clientInstallationId: installationId,
          });
        };
        socket.onmessage = function (event) {
          if (typeof event.data === 'string') {
            var frame = JSON.parse(event.data);
            if (frame.type === 'pairError') {
              reject(new Error(frame.code || 'pair-failed'));
              socket.close();
              return;
            }
            if (frame.type === 'pairAccept') {
              pairInstanceId = frame.instanceId;
              bId = secure.buildBId(frame.instanceId);
              sendText({ type: 'pakeA', pA: secure.toBase64Url(pA) });
              return;
            }
            if (frame.type === 'pakeB') {
              var pB = secure.fromBase64Url(frame.pB);
              var shared = secure.sharedFromA({ w, x, peerShare: pB });
              var tt = secure.buildTT({
                aId,
                bId,
                pA,
                pB,
                sharedSecret: shared,
                w,
              });
              var keys = secure.keySchedule(tt, aad);
              pairKeys = secure.pairTrafficKeys(keys.Ke);
              var macs = secure.confirmationMacs(keys.KcA, keys.KcB, tt);
              cB = macs.cB;
              sendText({ type: 'confirmA', cA: secure.toBase64Url(macs.cA) });
              return;
            }
            if (frame.type === 'confirmB') {
              if (!bytesEqual(secure.fromBase64Url(frame.cB), cB)) {
                reject(new Error('pair-confirmation-failed'));
                socket.close();
                return;
              }
              sealer = new secure.EnvelopeSealer(pairKeys.kC2S, secure.DIR_C2S);
              opener = new secure.EnvelopeOpener(pairKeys.kS2C, secure.DIR_S2C);
              accepted = true;
              return;
            }
            return;
          }
          if (accepted) {
            void handleSecureFrame(event.data).then(resolve).catch(reject);
          }
        };
        socket.onerror = function () {
          reject(new Error('remote-pair-failed'));
        };
        socket.onclose = function () {
          if (!accepted) {
            reject(new Error('remote-pair-closed'));
            return;
          }
          if (finishPair) {
            finishPair = null;
            reject(new Error('remote-pair-interrupted'));
          }
        };
      });
      await pairDone;
      await api.storage.local.set({
        remotePairingCode: '',
        remoteInstanceId: pairInstanceId,
      });
      try {
        socket.close();
      } catch {
        socket = null;
      }
      if (options.onPaired) {
        options.onPaired();
      }
    }

    /**
     * 建立重连通道
     * @param {object} config 扩展配置
     * @param {object} remote 地址信息
     * @returns {Promise<void>} 连接完成
     */
    async function reconnect(config, remote) {
      var credential = config.remoteCredential;
      if (!credential || !credential.credentialId || !credential.mutualKey) {
        throw new Error('remote-credential-missing');
      }
      var browser = detectBrowser();
      var origin = extensionOrigin(api);
      var target = remote.wsBase + '/bridge/v1';
      socket = new WebSocket(target, SUBPROTOCOL);
      socket.binaryType = 'arraybuffer';
      var challengeServerNonce = null;
      var challengeClientNonce = null;
      var reconnectTranscript = null;
      await new Promise(function (resolve, reject) {
        socket.onmessage = function (event) {
          if (typeof event.data !== 'string') {
            if (sealer && opener) {
              void handleSecureFrame(event.data).catch(function () {
                socket.close();
              });
            }
            return;
          }
          var frame = JSON.parse(event.data);
          if (frame.type === 'pairError') {
            reject(new Error(frame.code || 'auth-failed'));
            socket.close();
            return;
          }
          if (frame.type === 'reconnectChallenge') {
            challengeServerNonce = secure.fromBase64Url(frame.S);
            challengeClientNonce = secure.randomBytes(32);
            var mutualKey = secure.fromBase64Url(credential.mutualKey);
            reconnectTranscript = secure.buildRT({
              protocolVersion: PROTOCOL_VERSION,
              credentialId: credential.credentialId,
              browser,
              verifiedOrigin: origin,
              instanceId: config.remoteInstanceId || '',
            });
            var mac = secure.reconnectMacClient({
              mutualKey,
              serverNonce: challengeServerNonce,
              clientNonce: challengeClientNonce,
              transcript: reconnectTranscript,
            });
            sendText({
              type: 'reconnectResponse',
              credentialId: credential.credentialId,
              C: secure.toBase64Url(challengeClientNonce),
              mac: secure.toBase64Url(mac),
            });
            return;
          }
          if (frame.type === 'reconnectAccept') {
            var key = secure.fromBase64Url(credential.mutualKey);
            if (
              !challengeServerNonce ||
              !challengeClientNonce ||
              !reconnectTranscript
            ) {
              reject(new Error('reconnect-challenge-missing'));
              socket.close();
              return;
            }
            var expected = secure.reconnectMacServer({
              mutualKey: key,
              serverNonce: challengeServerNonce,
              clientNonce: challengeClientNonce,
              transcript: reconnectTranscript,
            });
            if (!bytesEqual(secure.fromBase64Url(frame.mac), expected)) {
              reject(new Error('server-auth-failed'));
              socket.close();
              return;
            }
            var traffic = secure.reconnectTrafficKeys(
              key,
              challengeServerNonce,
              challengeClientNonce,
            );
            sealer = new secure.EnvelopeSealer(traffic.kC2S, secure.DIR_C2S);
            opener = new secure.EnvelopeOpener(traffic.kS2C, secure.DIR_S2C);
            connected = true;
            resolve();
          }
        };
        socket.onerror = function () {
          if (!connected) {
            reject(new Error('remote-reconnect-failed'));
          }
        };
        socket.onclose = function () {
          if (!connected) {
            reject(new Error('remote-reconnect-closed'));
            return;
          }
          connected = false;
          sealer = null;
          opener = null;
          rejectPending('remote-unavailable');
          scheduleReconnect();
        };
      });
    }

    /**
     * 建立远端连接
     * @returns {Promise<void>} 连接完成
     */
    async function connect() {
      if (connected && socket) {
        return;
      }
      manualClose = false;
      var config = await options.getConfig();
      if (!isRemoteUrl(config.remoteUrl)) {
        return;
      }
      if (!config.remoteCredential && !config.remotePairingCode) {
        return;
      }
      var remote = parseRemote(config.remoteUrl);
      try {
        if (config.remoteCredential) {
          await reconnect(config, remote);
        } else {
          await pair(config, remote);
          await reconnect(await options.getConfig(), remote);
        }
        if (options.onConnected) {
          options.onConnected();
        }
      } catch (error) {
        connected = false;
        if (!config.remoteCredential) {
          await api.storage.local.set({ remotePairingCode: '' });
        }
        if (options.onAuthError) {
          options.onAuthError(error.message || 'remote-auth-failed');
        }
        scheduleReconnect();
      }
    }

    /**
     * 安排重连
     */
    function scheduleReconnect() {
      if (manualClose || reconnectTimer) {
        return;
      }
      reconnectTimer = setTimeout(function () {
        reconnectTimer = null;
        void connect();
      }, reconnectDelay);
      reconnectDelay = Math.min(reconnectDelay * 2, 60000);
    }

    /**
     * 发送远程请求
     * @param {string} method Yuna MDXP 方法
     * @param {object} params 参数
     * @returns {Promise<object>} 响应结果
     */
    async function request(method, params) {
      if (!connected) {
        throw new Error('remote-unavailable');
      }
      var requestId = 'remote-' + String((sequence += 1));
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () {
          pending.delete(requestId);
          reject(new Error('remote-timeout'));
        }, options.submitTimeoutMs || 15000);
        pending.set(requestId, {
          resolve: resolve,
          reject: reject,
          timer: timer,
        });
        void sendSecure({
          type: 'request',
          id: requestId,
          method: method,
          params: params || {},
        }).catch(function (error) {
          pending.delete(requestId);
          clearTimeout(timer);
          reject(error);
        });
      });
    }

    /**
     * 查询远程任务
     * @param {object} params 查询参数
     * @returns {Promise<object>} 任务列表
     */
    function listTasks(params) {
      return request('task/list', params || {});
    }

    /**
     * 暂停远程任务
     * @param {string} taskId 任务标识
     * @returns {Promise<object>} 操作结果
     */
    function pauseTask(taskId) {
      return request('task/pause', { taskId: taskId });
    }

    /**
     * 恢复远程任务
     * @param {string} taskId 任务标识
     * @returns {Promise<object>} 操作结果
     */
    function resumeTask(taskId) {
      return request('task/resume', { taskId: taskId });
    }

    /**
     * 删除远程任务
     * @param {string} taskId 任务标识
     * @returns {Promise<object>} 操作结果
     */
    function removeTask(taskId) {
      return request('task/remove', { taskId: taskId });
    }

    /**
     * 提交下载
     * @param {object} payload 提交内容
     * @returns {Promise<object>} 提交结果
     */
    async function submit(payload) {
      if (!connected) {
        throw new Error('remote-unavailable');
      }
      var url = payload.url || payload.uri || '';
      var requestId = 'remote-' + String((sequence += 1));
      var params = {
        kind: url.indexOf('magnet:') === 0 ? 'magnet' : 'url',
        uri: url,
      };
      if (payload.saveDir) {
        params.saveDir = payload.saveDir;
      }
      if (payload.filename) {
        params.filename = payload.filename;
      }
      if (payload.headers && typeof payload.headers === 'object') {
        params.headers = payload.headers;
      }
      if (Array.isArray(payload.cookies)) {
        params.cookies = payload.cookies;
      }
      if (payload.referrer) {
        params.referrer = payload.referrer;
      }
      if (payload.userAgent) {
        params.userAgent = payload.userAgent;
      }
      return new Promise(function (resolve, reject) {
        var timer = setTimeout(function () {
          pending.delete(requestId);
          reject(new Error('remote-timeout'));
        }, options.submitTimeoutMs || 15000);
        pending.set(requestId, { resolve: resolve, reject: reject, timer: timer });
        void sendSecure({
          type: 'request',
          id: requestId,
          method: 'download/add',
          params: params,
        }).catch(function (error) {
          pending.delete(requestId);
          clearTimeout(timer);
          reject(error);
        });
      }).then(function (result) {
        return {
          taskId:
            (result && result.gids && result.gids[0]) ||
            (result && result.task && result.task.id) ||
            '',
        };
      });
    }

    /**
     * 断开连接
     */
    function disconnect() {
      manualClose = true;
      connected = false;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      rejectPending('remote-unavailable');
      if (socket) {
        try {
          socket.close();
        } catch {
          socket = null;
        }
      }
      socket = null;
      sealer = null;
      opener = null;
    }

    return {
      connect: connect,
      disconnect: disconnect,
      submit: submit,
      listTasks: listTasks,
      pauseTask: pauseTask,
      resumeTask: resumeTask,
      removeTask: removeTask,
      isConnected: function () {
        return connected;
      },
    };
  }

  global.YunaRemoteClient = { createRemoteClient: createRemoteClient };
})(globalThis);
