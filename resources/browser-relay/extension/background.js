// info Yuna Browser Relay v2 后台服务：装配 side panel、relay 连接、事件与定时任务
// info 扩展优先使用原生消息主机，主机不可用时自动回退旧版 WebSocket 中继

importScripts(
  'worker/protocol.js',
  'worker/identity.js',
  'worker/tabs.js',
  'worker/attachments.js',
  'worker/calls.js',
  'worker/capture.js',
  'worker/select-options.js',
  'worker/scratch-page.js',
  'worker/page-shot.js',
  'worker/schedules.js',
  'worker/overlay-host.js',
  'worker/teach.js',
  'worker/side-panel.js',
  'worker/content-bridge.js',
  'worker/panel-handlers.js',
  'download-pairing.js',
  'foreign-frames.js',
  'debugger-ownership.js',
  'worker/gif.js',
  'worker/relay-events.js',
  'worker/relay-rpc.js',
  'worker/relay.js',
);

/** 安装版本（构建时由安装流程写入） */
const OMP_INSTALL_VERSION = '0.0.0';

/** 安装构建标识（构建时由安装流程写入） */
const OMP_INSTALL_BUILD = 'dev';

/** 暴露版本戳给连接层读取 */
globalThis.YunaInstall = { version: OMP_INSTALL_VERSION, build: OMP_INSTALL_BUILD };

/** 当前中继连接 */
let relayConnection = null;

/** 已连接的 side panel 端口 */
const panelPorts = new Set();

/** 最近一次中继状态 */
let relayStatus = { connected: false, mode: 'none', extensionVersion: OMP_INSTALL_VERSION };

/** 是否已完成初始化 */
let initialized = false;

/** 教学录制汇聚器 */
const teachCollector = globalThis.YunaRelay.teach.collector.createTeachCollector({
  now: function () {
    return Date.now();
  },
  capture: async function (tabId) {
    try {
      const capture = await globalThis.YunaRelay.capture.captureTab(tabId, { mode: 'viewport' });
      return capture && capture.image ? capture.image : null;
    } catch (error) {
      return null;
    }
  },
});

/**
 * 广播事件到全部 side panel
 * @param {object} event 事件
 */
function broadcastPanelEvent(event) {
  panelPorts.forEach(function (port) {
    try {
      port.postMessage({ kind: 'event', event: event });
    } catch (error) {
      panelPorts.delete(port);
    }
  });
}

/**
 * 更新中继状态并广播
 * @param {object} status 状态
 */
function updateRelayStatus(status) {
  relayStatus = status;
  broadcastPanelEvent({ event: 'relay', status: status });
}

/**
 * 发送 relay 事件
 * @param {object} message 事件消息
 */
function emitRelayEvent(message) {
  // info 下载事件同步广播给 side panel，供面板展示下载跟踪
  if (message && message.t === 'download') {
    broadcastPanelEvent({
      event: 'panel',
      frame: {
        op: 'download',
        download: message.download,
        ...(typeof message.tabId === 'number' ? { tabId: message.tabId } : {}),
      },
    });
  }
  if (relayConnection) {
    relayConnection.sendRelayMessage(message);
  }
}

/**
 * 读取当前活动标签
 * @param {number} windowId 窗口 id
 */
async function readActiveTab(windowId) {
  const tabs = await chrome.tabs.query({ active: true, windowId: windowId });
  const tab = tabs[0];
  if (!tab || typeof tab.id !== 'number') {
    return null;
  }
  return {
    tabId: tab.id,
    windowId: typeof tab.windowId === 'number' ? tab.windowId : windowId,
    url: typeof tab.url === 'string' ? tab.url : '',
    title: typeof tab.title === 'string' ? tab.title : '',
    favIconUrl: typeof tab.favIconUrl === 'string' ? tab.favIconUrl : undefined,
    groupId: typeof tab.groupId === 'number' ? tab.groupId : -1,
  };
}

/** 侧边栏请求处理器 */
const handlePanelRequest = globalThis.YunaRelay.panelHandlers.createPanelRequestHandler({
  getRelayStatus: function () {
    return relayStatus;
  },
  readActiveTab: readActiveTab,
  teachCollector: teachCollector,
  callRelay: function (call) {
    if (!relayConnection) {
      return Promise.reject(new Error('中继未连接，无法获取历史会话'));
    }
    return relayConnection.call(call);
  },
  postPanel: function (frame) {
    // info 对话帧经 panel-chat 通道发往主进程（原生主机），未连接时静默失败
    if (!relayConnection) {
      return false;
    }
    return relayConnection.postPanel(frame);
  },
});

/**
 * 安装 side panel 端口服务
 */
function installPanelHub() {
  chrome.runtime.onConnect.addListener(function (port) {
    if (port.name !== globalThis.YunaRelay.protocol.PANEL_PORT) {
      return;
    }
    panelPorts.add(port);
    port.onDisconnect.addListener(function () {
      panelPorts.delete(port);
    });
    port.onMessage.addListener(function (message) {
      if (!message || typeof message !== 'object') {
        return;
      }
      if (message.kind === 'hello') {
        port.postMessage({ kind: 'event', event: { event: 'relay', status: relayStatus } });
        return;
      }
      if (message.kind !== 'request' || typeof message.id !== 'number') {
        return;
      }
      handlePanelRequest(message.request)
        .then(function (result) {
          port.postMessage({ kind: 'response', id: message.id, ok: true, result: result });
        })
        .catch(function (error) {
          port.postMessage({
            kind: 'response',
            id: message.id,
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          });
        });
    });
  });
}

/**
 * 安装定时任务
 */
function installScheduledJobs() {
  globalThis.YunaRelay.schedules.installSchedules({
    now: function () {
      return Date.now();
    },
    readShortcuts: async function () {
      const stored = await chrome.storage.local.get(globalThis.YunaRelay.schedules.SHORTCUTS_KEY);
      const value = stored[globalThis.YunaRelay.schedules.SHORTCUTS_KEY];
      return Array.isArray(value) ? value.slice() : [];
    },
    writeShortcuts: async function (shortcuts) {
      const patch = {};
      patch[globalThis.YunaRelay.schedules.SHORTCUTS_KEY] = shortcuts;
      await chrome.storage.local.set(patch);
    },
    alarms: {
      getAll: function () {
        return chrome.alarms.getAll();
      },
      create: function (name, info) {
        return chrome.alarms.create(name, info);
      },
      clear: function (name) {
        return chrome.alarms.clear(name);
      },
    },
    onDue: function (shortcut) {
      broadcastPanelEvent({ event: 'scheduledRun', shortcutId: shortcut.id });
      chrome.notifications.create('yuna-shortcut:' + String(shortcut.id) + ':' + String(Date.now()), {
        type: 'basic',
        iconUrl: 'icons/128.png',
        title: 'Yuna 快捷指令已触发',
        message: typeof shortcut.name === 'string' ? shortcut.name : '定时任务',
      });
    },
    report: function (error) {
      console.error('Yuna 定时任务失败:', error);
    },
  });
}

/**
 * 启动中继连接
 */
function startRelay() {
  relayConnection = globalThis.YunaRelay.relay.createRelayConnection({
    nativeHost: globalThis.YunaRelay.protocol.NATIVE_HOST,
    legacyPort: globalThis.YunaRelay.protocol.LEGACY_RELAY_PORT,
    onStatus: updateRelayStatus,
    onRelayMessage: function (message) {
      if (message && (message.t === 'rpc' || message.t === 'callResult' || message.t === 'input')) {
        return;
      }
      broadcastPanelEvent({ event: 'relayMessage', message: message });
    },
    onPanelFrame: function (frame) {
      broadcastPanelEvent({ event: 'panel', frame: frame });
    },
  });
  relayConnection.connect();
}

/** 扩展安装或浏览器启动时初始化 */
function initialize() {
  if (initialized) {
    return;
  }
  initialized = true;
  globalThis.YunaRelay.sidePanel.installSidePanelEntry({
    isOpen: function (windowId) {
      return false;
    },
  });
  // info 归属校正：中继 hello 上报的附加标签只保留本扩展真正附加的那些
  globalThis.YunaRelay.tabs.getAttachedTabIds =
    globalThis.YunaRelay.debuggerOwnership.readOwnedAttachedTabIds;
  globalThis.YunaRelay.gif.installGifExport();
  installPanelHub();
  globalThis.YunaRelay.contentBridge.installContentBridge({
    broadcastPanelEvent: broadcastPanelEvent,
    teachCollector: teachCollector,
  });
  globalThis.YunaRelay.relayEvents.installRelayEvents(emitRelayEvent);
  installScheduledJobs();
  startRelay();
}

chrome.runtime.onInstalled.addListener(initialize);
chrome.runtime.onStartup.addListener(initialize);
initialize();
