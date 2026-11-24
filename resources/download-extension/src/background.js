(function () {
  'use strict';

  var api = globalThis.browser || globalThis.chrome;

  if (typeof globalThis.importScripts === 'function') {
    globalThis.importScripts(
      api.runtime.getURL('shared/constants.js'),
      api.runtime.getURL('src/relay/background.js'),
      api.runtime.getURL('shared/url-policy.js'),
      api.runtime.getURL('shared/media-policy.js'),
      api.runtime.getURL('shared/takeover.js'),
      api.runtime.getURL('shared/download-ledger.js'),
      api.runtime.getURL('shared/takeover-probe.js'),
      api.runtime.getURL('shared/takeover-config.js'),
      api.runtime.getURL('shared/bridge-api.js'),
      api.runtime.getURL('shared/native-client.js'),
      api.runtime.getURL('vendor/secure-bridge.js'),
      api.runtime.getURL('shared/mbp1-envelope.js'),
      api.runtime.getURL('src/submit-service.js'),
      api.runtime.getURL('src/socket-handshake.js'),
      api.runtime.getURL('src/socket-client.js'),
      api.runtime.getURL('src/remote-client.js'),
      api.runtime.getURL('src/interception/hold.js'),
      api.runtime.getURL('src/interception/handoff.js'),
      api.runtime.getURL('src/interception/confirmation.js'),
      api.runtime.getURL('src/interception/chromium.js'),
      api.runtime.getURL('src/interception/firefox.js'),
      api.runtime.getURL('src/interception/early.js'),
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
  var remoteFactory = globalThis.YunaRemoteClient;
  var downloadHandlerFactory = globalThis.YunaDownloadHandler;
  var mediaDetectorFactory = globalThis.YunaMediaDetector;
  var takeoverPolicy = globalThis.YunaTakeover;
  var takeoverConfig = globalThis.YunaTakeoverConfig;
  var ledgerFactory = globalThis.YunaDownloadLedger;
  var handoffFactory = globalThis.YunaInterceptionHandoff;
  var confirmationFactory = globalThis.YunaInterceptionConfirmation;
  var chromiumInterception = globalThis.YunaInterceptionChromium;
  var firefoxInterception = globalThis.YunaInterceptionFirefox;
  var earlyInterception = globalThis.YunaInterceptionEarly;
  var MENU_ID = 'yuna-download-link';
  var badgeTimer = null;
  // info 本轮服务工作线程启动时间：早于该时间的下载项视为浏览器重启恢复项，不重复接管
  var bootTime = Date.now();

  /** 下载配置存储键（与 IDE relay 的 token/port 隔离） */
  var DOWNLOAD_CONFIG_KEY = 'download';

  /** 读取下载扩展配置 */
  async function readConfig() {
    var raw = await api.storage.local.get(DOWNLOAD_CONFIG_KEY);
    var stored =
      raw[DOWNLOAD_CONFIG_KEY] &&
      typeof raw[DOWNLOAD_CONFIG_KEY] === 'object'
        ? raw[DOWNLOAD_CONFIG_KEY]
        : {};
    var config = Object.assign(
      {},
      constants.storageDefaults,
      stored,
    );
    if (!config.installationId) {
      config.installationId = crypto.randomUUID();
      await api.storage.local.set({ [DOWNLOAD_CONFIG_KEY]: config });
    }
    return config;
  }

  /** 保存下载扩展配置 */
  async function saveConfig(patch) {
    var current = await readConfig();
    var next = Object.assign({}, current, patch);
    await api.storage.local.set({ [DOWNLOAD_CONFIG_KEY]: next });
    return next;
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
    await saveConfig({ lastError: message || reason || '操作失败' });
  }

  var localBrowser = detectBrowser();
  var localOrigin = api.runtime.getURL('').replace(/\/$/, '');
  var socketClient = socketFactory.createSocketClient({
    getConfig: readConfig,
    // info 连接前探测真实桥端口，端口漂移时回写配置（WS 侧不读死端口）
    findPort: function (config) {
      return bridgeApi.findBridgePort(config);
    },
    onPortDiscovered: function (port) {
      void saveConfig({ bridgePort: port });
    },
    browser: localBrowser,
    origin: localOrigin,
    extensionId:
      localBrowser === 'firefox' ? new URL(localOrigin).host : api.runtime.id,
    onConnected: function () {
      setBadge('');
    },
    onAuthError: function (reason) {
      var rejected =
        reason === 'invalid-token' ||
        reason === 'authentication-failed' ||
        reason === 'credentials-rejected' ||
        reason === 'origin-rejected' ||
        reason === 'confirmation-failed' ||
        reason === 'handshake-missing';
      if (rejected) {
        void saveConfig({
          token: '',
          clientId: '',
          lastError: '本地桥认证失败，请重新配对',
        });
      }
    },
    onRevoked: function () {
      void saveConfig({
        token: '',
        clientId: '',
        lastError: '扩展授权已被撤销',
      });
    },
  });

  var remoteClient = remoteFactory.createRemoteClient({
    api: api,
    getConfig: readConfig,
    onConnected: function () {
      setBadge('');
    },
    onAuthError: function (reason) {
      void saveConfig({
        lastError: '远程连接失败：' + reason,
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
    remoteClient: remoteClient,
    readConfig: readConfig,
    setBadge: setBadge,
    rememberError: rememberError,
    onAuthFailure: function () {
      socketClient.disconnect();
      nativeClient.reset('native-auth-failed');
    },
    clearToken: function () {
      return saveConfig({ token: '', clientId: '' });
    },
  });

  /** 读取接管配置 */
  function getTakeoverConfig() {
    return takeoverConfig.read(api, takeoverPolicy);
  }

  // info 浏览器下载台账：跨重启记住已由浏览器处理的地址，避免恢复会话后重复接管
  var downloadLedger = ledgerFactory.createLedger(api);

  var handoff = handoffFactory.createHandoffService({
    submitService: submitService,
    getTakeoverConfig: getTakeoverConfig,
  });

  /** 浏览器回退下载 */
  function fallbackToBrowser(url) {
    handoff.markFallback(url);
    return api.downloads.download({ url: url });
  }

  /** 浏览器自行下载完成时持久记账，恢复会话后不再重复接管 */
  function watchBrowserDownloads() {
    if (!api.downloads || !api.downloads.onChanged) {
      return;
    }
    api.downloads.onChanged.addListener(function (delta) {
      if (!delta || !delta.state || delta.state.current !== 'complete') {
        return;
      }
      Promise.resolve(api.downloads.search({ id: delta.id }))
        .then(function (items) {
          var item = items && items[0];
          if (!item) {
            return;
          }
          // info 同时记录原始地址与最终地址，规避重定向后两侧键不一致
          var finalUrl = takeoverPolicy.pickDownloadUrl(item);
          if (finalUrl) {
            void downloadLedger.mark(finalUrl);
          }
          if (item.url && item.url !== finalUrl) {
            void downloadLedger.mark(item.url);
          }
        })
        .catch(function () {});
    });
  }

  var confirmation = confirmationFactory.createConfirmationService({
    api: api,
    handoff: handoff,
    fallbackToBrowser: fallbackToBrowser,
  });

  var downloadHandler = downloadHandlerFactory.createDownloadHandler({
    api: api,
    policy: policy,
    submitService: submitService,
    menuId: MENU_ID,
    readConfig: readConfig,
    getTakeoverConfig: getTakeoverConfig,
    handoff: handoff,
    confirmation: confirmation,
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

  var earlyRuntime = earlyInterception.register({
    api: api,
    handoff: handoff,
    confirmation: confirmation,
    getTakeoverConfig: getTakeoverConfig,
    readConfig: readConfig,
    isFirefox: detectBrowser() === 'firefox',
    isBrowserHandled: downloadLedger.isMarked,
  });
  var isEarlyCancelled = earlyRuntime
    ? earlyRuntime.isEarlyCancelled
    : function () {
        return false;
      };
  var chromiumRuntime = chromiumInterception.register({
    api: api,
    handoff: handoff,
    confirmation: confirmation,
    getTakeoverConfig: getTakeoverConfig,
    readConfig: readConfig,
    bootTime: bootTime,
    isBrowserHandled: downloadLedger.isMarked,
    setBadge: setBadge,
  });
  firefoxInterception.register({
    api: api,
    handoff: handoff,
    confirmation: confirmation,
    getTakeoverConfig: getTakeoverConfig,
    readConfig: readConfig,
    isEarlyCancelled: isEarlyCancelled,
    isHeld: chromiumRuntime ? chromiumRuntime.isHeld : null,
    isFallback: handoff.isFallback,
    bootTime: bootTime,
    isBrowserHandled: downloadLedger.isMarked,
    setBadge: setBadge,
  });

  /** 处理扩展消息 */
  var messageHandler = globalThis.YunaPairingMessages.createMessageHandler({
    api: api,
    policy: policy,
    bridgeApi: bridgeApi,
    socketClient: socketClient,
    remoteClient: remoteClient,
    nativeClient: nativeClient,
    readConfig: readConfig,
    saveConfig: saveConfig,
    getTakeoverConfig: getTakeoverConfig,
    saveTakeoverConfig: function (config) {
      return takeoverConfig.save(api, config);
    },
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
      if (config.remoteUrl) {
        void remoteClient.connect();
      }
      if (config.token) {
        void socketClient.connect();
        void nativeClient.ping(config);
      }
    });
  }

  api.runtime.onInstalled.addListener(bootstrap);
  api.runtime.onStartup.addListener(bootstrap);
  api.contextMenus.onClicked.addListener(function (info) {
    void downloadHandler.handleMenuClick(info);
  });
  api.alarms.onAlarm.addListener(function (alarm) {
    if (alarm.name === 'yuna-download-bridge-heartbeat') {
      void readConfig().then(function (config) {
        if (config.remoteUrl) {
          void remoteClient.connect();
        }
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

  /** 扫描当前页资源 */
  async function scanPageResources() {
    if (
      !api.tabs ||
      !api.scripting ||
      typeof api.scripting.executeScript !== 'function'
    ) {
      throw new Error('当前浏览器不支持页面资源扫描');
    }
    var tabs = await api.tabs.query({
      active: true,
      currentWindow: true,
    });
    var tab = tabs && tabs[0];
    if (!tab || typeof tab.id !== 'number') {
      throw new Error('未找到当前标签页');
    }
    var results = await api.scripting.executeScript({
      target: { tabId: tab.id },
      func: function () {
        var found = [];
        document
          .querySelectorAll('video, audio, source, img, a[href]')
          .forEach(function (element) {
            var value =
              element.currentSrc ||
              element.src ||
              element.getAttribute('href') ||
              '';
            if (typeof value === 'string' && value) {
              found.push(value);
            }
          });
        performance.getEntriesByType('resource').forEach(function (entry) {
          if (typeof entry.name === 'string' && entry.name) {
            found.push(entry.name);
          }
        });
        return Array.from(new Set(found)).slice(0, 200);
      },
    });
    var items = [];
    (Array.isArray(results) ? results : []).forEach(function (entry) {
      if (entry && Array.isArray(entry.result)) {
        entry.result.forEach(function (url) {
          if (
            typeof url === 'string' &&
            /^https?:\/\//i.test(url) &&
            items.indexOf(url) < 0
          ) {
            items.push(url);
          }
        });
      }
    });
    return { pageUrl: tab.url || '', items: items };
  }

  /** 提交页面选中资源 */
  async function submitPageResources(urls, pageUrl) {
    if (!Array.isArray(urls) || urls.length === 0) {
      return { ok: true, accepted: 0, failed: 0 };
    }
    var accepted = 0;
    var failed = 0;
    for (var index = 0; index < urls.length; index += 1) {
      var url = urls[index];
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
        failed += 1;
        continue;
      }
      var result = await submitService.submitPayload({
        url: url,
        filename: policy.filenameFromUrl(url),
        referrer: pageUrl,
        userAgent: navigator.userAgent,
        cookies: await submitService.readCookies(url),
        submitId: 'page:' + Date.now() + ':' + index,
      });
      if (result.ok) {
        accepted += 1;
      } else {
        failed += 1;
      }
    }
    return { ok: failed === 0, accepted: accepted, failed: failed };
  }

  api.runtime.onMessage.addListener(function (message, _sender, sendResponse) {
    var pageResourcesResult = null;
    if (message && message.type === 'page-resources') {
      pageResourcesResult =
        message.action === 'submit'
          ? submitPageResources(message.urls, message.pageUrl)
          : scanPageResources();
    }
    var taskResult = null;
    if (
      message &&
      (message.type === 'tasks' || message.type === 'remote-tasks')
    ) {
      taskResult = (async function () {
        var useRemote =
          message.type === 'remote-tasks' || remoteClient.isConnected();
        if (useRemote) {
          if (!remoteClient.isConnected()) {
            return { ok: false, reason: 'remote-unavailable' };
          }
          if (message.action === 'list') {
            var remoteList = await remoteClient.listTasks({
              status: message.status || 'all',
              offset: 0,
              limit: 50,
            });
            return { ok: true, tasks: remoteList.tasks || [] };
          }
          if (message.action === 'pause') {
            await remoteClient.pauseTask(String(message.taskId || ''));
            return { ok: true };
          }
          if (message.action === 'resume') {
            await remoteClient.resumeTask(String(message.taskId || ''));
            return { ok: true };
          }
          if (message.action === 'remove') {
            await remoteClient.removeTask(String(message.taskId || ''));
            return { ok: true };
          }
          return { ok: false, reason: 'protocol' };
        }
        var config = await readConfig();
        if (message.action === 'list') {
          var localList = await bridgeApi.listTasks(config, {
            status: message.status || 'all',
          });
          return { ok: true, tasks: localList.tasks || [] };
        }
        if (message.action === 'pause') {
          await bridgeApi.pauseTask(config, String(message.taskId || ''));
          return { ok: true };
        }
        if (message.action === 'resume') {
          await bridgeApi.resumeTask(config, String(message.taskId || ''));
          return { ok: true };
        }
        if (message.action === 'remove') {
          await bridgeApi.removeTask(config, String(message.taskId || ''));
          return { ok: true };
        }
        return { ok: false, reason: 'protocol' };
      })();
    }
    var relayResult = null;
    if (message && message.type === 'relay:state') {
      relayResult = globalThis.YunaRelay
        ? globalThis.YunaRelay.status().then(function (relay) {
            return { ok: true, relay: relay };
          })
        : Promise.resolve({
            ok: true,
            relay: { available: false },
          });
    } else if (message && message.type === 'relay:settings') {
      relayResult = globalThis.YunaRelay
        ? globalThis.YunaRelay.saveSettings(message.relay || {}).then(
            function () {
              return { ok: true };
            },
          )
        : Promise.reject(new Error('relay unavailable'));
    }
    var result =
      pageResourcesResult ||
      taskResult ||
      relayResult ||
      confirmation.handleMessage(message) ||
      messageHandler(message);
    if (globalThis.browser) {
      return result.catch(mapError);
    }
    void result
      .then(function (value) {
        sendResponse(value);
      })
      .catch(function (error) {
        sendResponse(mapError(error));
      });
    return true;
  });

  watchBrowserDownloads();
  bootstrap();
})();
