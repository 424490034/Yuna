(function () {
  'use strict';

  var api = globalThis.browser || globalThis.chrome;

  if (typeof globalThis.importScripts === 'function') {
    globalThis.importScripts(
      api.runtime.getURL('shared/constants.js'),
      api.runtime.getURL('shared/url-policy.js'),
      api.runtime.getURL('shared/media-policy.js'),
      api.runtime.getURL('shared/bridge-api.js'),
      api.runtime.getURL('shared/native-client.js'),
      api.runtime.getURL('src/submit-service.js'),
      api.runtime.getURL('src/socket-client.js'),
      api.runtime.getURL('src/download-handler.js'),
      api.runtime.getURL('src/media-detector.js'),
      api.runtime.getURL('src/pairing-messages.js'),
    );
  }

  var constants = globalThis.YunaBridgeConstants;
  var policy = globalThis.YunaBridgePolicy;
  var mediaPolicy = globalThis.YunaMediaPolicy;
  var bridgeApi = globalThis.YunaBridgeApi;
  var nativeFactory = globalThis.YunaNativeClient;
  var submitFactory = globalThis.YunaSubmitService;
  var socketFactory = globalThis.YunaSocketClient;
  var downloadHandlerFactory = globalThis.YunaDownloadHandler;
  var mediaDetectorFactory = globalThis.YunaMediaDetector;
  var MENU_ID = 'yuna-download-link';
  var badgeTimer = null;

  /** 读取扩展配置 */
  async function readConfig() {
    var stored = await api.storage.local.get(constants.storageDefaults);
    if (!stored.installationId) {
      stored.installationId = crypto.randomUUID();
      await api.storage.local.set({ installationId: stored.installationId });
    }
    return stored;
  }

  /** 保存扩展配置 */
  async function saveConfig(patch) {
    await api.storage.local.set(patch);
    return readConfig();
  }

  /** 识别浏览器类型 */
  function detectBrowser() {
    var ua = navigator.userAgent || '';
    if (/Firefox\//.test(ua)) {
      return 'firefox';
    }
    if (/Edg\//.test(ua)) {
      return 'edge';
    }
    return 'chromium';
  }

  /** 清理徽标 */
  function clearBadgeSoon() {
    if (badgeTimer) {
      clearTimeout(badgeTimer);
    }
    badgeTimer = setTimeout(function () {
      if (api.action) {
        api.action.setBadgeText({ text: '' });
      }
    }, 4000);
  }

  /** 设置徽标 */
  function setBadge(text) {
    if (api.action) {
      api.action.setBadgeText({ text: text });
      clearBadgeSoon();
    }
  }

  /** 记录错误并更新徽标 */
  async function rememberError(reason, message) {
    setBadge('!');
    await api.storage.local.set({
      lastError: message || reason || '操作失败',
    });
  }

  var socketClient = socketFactory.createSocketClient({
    getConfig: readConfig,
    onConnected: function () {
      setBadge('');
    },
    onAuthError: function (reason) {
      if (reason === 'invalid-token') {
        void api.storage.local.set({
          token: '',
          clientId: '',
          lastError: '配对令牌已失效，请重新配对',
        });
      }
    },
    onRevoked: function () {
      void api.storage.local.set({
        token: '',
        clientId: '',
        lastError: '扩展授权已被撤销',
      });
    },
  });

  var nativeClient = nativeFactory.createNativeClient({
    api: api,
    hostName: constants.nativeHostName,
    protocolVersion: constants.nativeProtocolVersion,
    origin: api.runtime.getURL('').replace(/\/$/, ''),
  });

  var submitService = submitFactory.createSubmitService({
    api: api,
    bridgeApi: bridgeApi,
    nativeClient: nativeClient,
    socketClient: socketClient,
    readConfig: readConfig,
    setBadge: setBadge,
    rememberError: rememberError,
    onAuthFailure: function () {
      socketClient.disconnect();
      nativeClient.reset('native-auth-failed');
    },
  });

  var downloadHandler = downloadHandlerFactory.createDownloadHandler({
    api: api,
    policy: policy,
    submitService: submitService,
    menuId: MENU_ID,
    readConfig: readConfig,
    setBadge: setBadge,
    rememberError: rememberError,
  });

  var mediaDetector = mediaDetectorFactory.createMediaDetector({
    api: api,
    policy: mediaPolicy,
    submitService: submitService,
    readConfig: readConfig,
    setBadge: setBadge,
    rememberError: rememberError,
  });
  mediaDetector.register();

  /** 处理扩展消息 */
  var messageHandler = globalThis.YunaPairingMessages.createMessageHandler({
    api: api,
    policy: policy,
    bridgeApi: bridgeApi,
    socketClient: socketClient,
    nativeClient: nativeClient,
    readConfig: readConfig,
    saveConfig: saveConfig,
    rememberError: rememberError,
    setBadge: setBadge,
    detectBrowser: detectBrowser,
  });
  /** 创建右键菜单 */
  function createContextMenu() {
    var created = api.contextMenus.create({
      id: MENU_ID,
      title: '使用 Yuna 下载',
      contexts: ['link'],
    });
    if (created && typeof created.catch === 'function') {
      created.catch(function () {
        // 菜单已存在时忽略
      });
    }
  }

  /** 初始化右键菜单与心跳 */
  function bootstrap() {
    if (api.contextMenus) {
      if (globalThis.browser) {
        Promise.resolve(api.contextMenus.removeAll())
          .then(createContextMenu)
          .catch(createContextMenu);
      } else {
        api.contextMenus.removeAll(createContextMenu);
      }
    }
    if (api.alarms) {
      api.alarms.create('yuna-download-bridge-heartbeat', {
        periodInMinutes: 4,
      });
    }
    void readConfig().then(function (config) {
      if (config.token) {
        void socketClient.connect();
        void nativeClient.ping(config);
      }
    });
  }

  api.runtime.onInstalled.addListener(bootstrap);
  api.runtime.onStartup.addListener(bootstrap);
  api.downloads.onCreated.addListener(function (item) {
    void downloadHandler.handleDownloadCreated(item);
  });
  api.contextMenus.onClicked.addListener(function (info) {
    void downloadHandler.handleMenuClick(info);
  });
  api.alarms.onAlarm.addListener(function (alarm) {
    if (alarm.name === 'yuna-download-bridge-heartbeat') {
      void readConfig().then(function (config) {
        if (config.token) {
          void socketClient.connect();
          void nativeClient.ping(config);
        }
      });
    }
  });
  /** 转换消息错误 */
  function mapError(error) {
    return {
      ok: false,
      reason: error.reason || 'protocol',
      message: error.message || '操作失败',
    };
  }

  api.runtime.onMessage.addListener(function (message, _sender, sendResponse) {
    if (globalThis.browser) {
      return messageHandler(message).catch(mapError);
    }
    void messageHandler(message)
      .then(function (result) {
        sendResponse(result);
      })
      .catch(function (error) {
        sendResponse(mapError(error));
      });
    return true;
  });

  bootstrap();
})();
