// info Yuna Browser Relay v2 后台服务：装配 side panel、relay 连接、事件与定时任务
// info 扩展优先使用原生消息主机，主机不可用时自动回退旧版 WebSocket 中继

importScripts(
  'worker/protocol.js',
  'worker/identity.js',
  'worker/tabs.js',
  'worker/calls.js',
  'worker/capture.js',
  'worker/select-options.js',
  'worker/scratch-page.js',
  'worker/page-shot.js',
  'worker/schedules.js',
  'worker/relay-rpc.js',
  'worker/relay-events.js',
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

/**
 * 处理 side panel 请求
 * @param {object} request 请求
 * @returns {Promise<unknown>} 结果
 */
async function handlePanelRequest(request) {
  if (!request || typeof request.op !== 'string') {
    throw new Error('请求格式不合法');
  }
  switch (request.op) {
    case 'relayStatus':
      return relayStatus;
    case 'tabs':
      return await globalThis.YunaRelay.tabs.listTabSnapshots();
    case 'activeTab':
      return await readActiveTab(request.windowId);
    case 'activateTab':
      await globalThis.YunaRelay.tabs.focusTab(request.tabId);
      return null;
    case 'capture':
      return await globalThis.YunaRelay.capture.captureTab(request.tabId, request);
    case 'reload':
      chrome.runtime.reload();
      return null;
    default:
      throw new Error('不支持的请求: ' + request.op);
  }
}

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
 * 打开指定窗口的侧边栏
 * @param {number} windowId 窗口 id
 */
function openSidePanel(windowId) {
  if (!chrome.sidePanel || typeof chrome.sidePanel.open !== 'function') {
    return;
  }
  chrome.sidePanel.open({ windowId: windowId }).catch(function (error) {
    console.error('打开侧边栏失败:', error);
  });
}

/**
 * 安装侧边栏入口
 */
function installSidePanelEntry() {
  if (!chrome.sidePanel) {
    return;
  }
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch(function (error) {
      console.error('设置侧边栏行为失败:', error);
    });
  chrome.action.onClicked.addListener(function (tab) {
    if (tab && typeof tab.windowId === 'number') {
      openSidePanel(tab.windowId);
    }
  });
  chrome.commands.onCommand.addListener(function (command) {
    if (command !== 'toggle-side-panel') {
      return;
    }
    chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(function (tabs) {
      const tab = tabs[0];
      if (tab && typeof tab.windowId === 'number') {
        openSidePanel(tab.windowId);
      }
    });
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
  });
  relayConnection.connect();
}

/** 扩展安装或浏览器启动时初始化 */
function initialize() {
  if (initialized) {
    return;
  }
  initialized = true;
  installSidePanelEntry();
  installPanelHub();
  globalThis.YunaRelay.relayEvents.installRelayEvents(emitRelayEvent);
  installScheduledJobs();
  startRelay();
}

chrome.runtime.onInstalled.addListener(initialize);
chrome.runtime.onStartup.addListener(initialize);
initialize();
