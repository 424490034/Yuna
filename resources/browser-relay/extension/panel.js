// info Yuna 浏览器中继侧边栏脚本：连接后台服务，展示中继状态与标签并触发截图
// info 所有请求都带编号与超时，避免后台无响应时界面永久等待
(function () {
  'use strict';

  /** side panel 端口名 */
  var PANEL_PORT = 'yuna-panel';
  /** 请求超时（毫秒） */
  var REQUEST_TIMEOUT_MS = 15000;

  var port = null;
  var nextRequestId = 1;
  var pending = new Map();

  /** 读取元素 */
  function byId(id) {
    return document.getElementById(id);
  }

  /** 显示错误 */
  function showError(message) {
    var element = byId('relay-error');
    if (!element) {
      return;
    }
    element.textContent = message;
    element.hidden = message.length === 0;
  }

  /** 发送请求 */
  function request(requestBody) {
    return new Promise(function (resolve, reject) {
      if (!port) {
        reject(new Error('后台服务未连接'));
        return;
      }
      var id = nextRequestId;
      nextRequestId += 1;
      var timer = setTimeout(function () {
        pending.delete(id);
        reject(new Error('后台响应超时'));
      }, REQUEST_TIMEOUT_MS);
      pending.set(id, { resolve: resolve, reject: reject, timer: timer });
      try {
        port.postMessage({ kind: 'request', id: id, request: requestBody });
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /** 渲染连接状态 */
  function renderStatus(status) {
    var dot = byId('relay-dot');
    var label = byId('relay-status');
    if (dot) {
      dot.classList.toggle('is-on', Boolean(status && status.connected));
    }
    if (!label) {
      return;
    }
    if (!status) {
      label.textContent = '未知状态';
      return;
    }
    var modeText = status.mode === 'native' ? '原生消息' : status.mode === 'legacy' ? '旧版 WebSocket' : '未连接';
    var version = status.extensionVersion ? ' · 版本 ' + status.extensionVersion : '';
    label.textContent = (status.connected ? '已连接' : '未连接') + ' · ' + modeText + version;
  }

  /** 渲染标签列表 */
  function renderTabs(tabs) {
    var list = byId('relay-tabs');
    if (!list) {
      return;
    }
    list.textContent = '';
    if (!Array.isArray(tabs) || tabs.length === 0) {
      var empty = document.createElement('li');
      empty.className = 'relay-status';
      empty.textContent = '没有可显示的标签';
      list.appendChild(empty);
      return;
    }
    tabs.forEach(function (tab) {
      var item = document.createElement('li');
      var button = document.createElement('button');
      button.type = 'button';
      button.className = 'relay-tab';
      var title = document.createElement('span');
      title.className = 'relay-tab-title';
      title.textContent = tab.title || tab.url || '未命名标签';
      var url = document.createElement('span');
      url.className = 'relay-tab-url';
      url.textContent = tab.url || '';
      button.appendChild(title);
      button.appendChild(url);
      button.addEventListener('click', function () {
        request({ op: 'activateTab', tabId: tab.tabId }).catch(function (error) {
          showError(error.message);
        });
      });
      item.appendChild(button);
      list.appendChild(item);
    });
  }

  /** 刷新状态与标签 */
  async function refresh() {
    showError('');
    try {
      var status = await request({ op: 'relayStatus' });
      renderStatus(status);
      var tabs = await request({ op: 'tabs' });
      renderTabs(tabs);
    } catch (error) {
      showError(error.message);
    }
  }

  /** 截取当前活动标签 */
  async function captureActive() {
    showError('');
    try {
      var current = await chrome.windows.getCurrent();
      var active = await request({ op: 'activeTab', windowId: current.id });
      if (!active) {
        throw new Error('当前窗口没有活动标签');
      }
      var capture = await request({ op: 'capture', tabId: active.tabId, mode: 'viewport' });
      if (!capture || !capture.image) {
        throw new Error('截图失败');
      }
      var card = byId('relay-capture-card');
      var image = byId('relay-capture-image');
      var meta = byId('relay-capture-meta');
      if (card && image) {
        image.src = 'data:' + capture.image.mimeType + ';base64,' + capture.image.data;
        card.hidden = false;
      }
      if (meta) {
        meta.textContent = capture.width + ' x ' + capture.height + ' · ' + (capture.url || '');
      }
    } catch (error) {
      showError(error.message);
    }
  }

  /** 处理后台事件 */
  function handleEvent(event) {
    if (!event || typeof event.event !== 'string') {
      return;
    }
    if (event.event === 'relay') {
      renderStatus(event.status);
      return;
    }
    if (event.event === 'scheduledRun') {
      showError('定时任务已触发: ' + String(event.shortcutId));
    }
  }

  /** 连接后台端口 */
  function connect() {
    port = chrome.runtime.connect({ name: PANEL_PORT });
    port.onMessage.addListener(function (message) {
      if (!message || typeof message !== 'object') {
        return;
      }
      if (message.kind === 'event') {
        handleEvent(message.event);
        return;
      }
      if (message.kind === 'response' && typeof message.id === 'number') {
        var entry = pending.get(message.id);
        if (!entry) {
          return;
        }
        pending.delete(message.id);
        clearTimeout(entry.timer);
        if (message.ok === true) {
          entry.resolve(message.result);
        } else {
          entry.reject(new Error(typeof message.error === 'string' ? message.error : '请求失败'));
        }
      }
    });
    port.onDisconnect.addListener(function () {
      port = null;
      pending.forEach(function (entry) {
        clearTimeout(entry.timer);
        entry.reject(new Error('后台端口已断开'));
      });
      pending.clear();
      showError('后台服务已断开，正在重连…');
      setTimeout(connect, 1500);
    });
    port.postMessage({ kind: 'hello' });
    void refresh();
  }

  chrome.windows.getCurrent().then(function (current) {
    if (typeof current.id === 'number') {
      window.yunaWindowId = current.id;
    }
  });

  var refreshButton = byId('relay-refresh');
  if (refreshButton) {
    refreshButton.addEventListener('click', function () {
      void refresh();
    });
  }
  var captureButton = byId('relay-capture');
  if (captureButton) {
    captureButton.addEventListener('click', function () {
      void captureActive();
    });
  }
  var reloadButton = byId('relay-reload');
  if (reloadButton) {
    reloadButton.addEventListener('click', function () {
      request({ op: 'reload' }).catch(function () {
        chrome.runtime.reload();
      });
    });
  }

  connect();
})();
