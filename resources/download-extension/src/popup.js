(function () {
  'use strict';

  var api = globalThis.browser || globalThis.chrome;
  var ORIGINS = ['http://*/*', 'https://*/*'];

  /** 查询元素 */
  function byId(id) {
    return document.getElementById(id);
  }

  /** 发送消息到后台 */
  function send(message) {
    if (globalThis.browser) {
      return api.runtime.sendMessage(message);
    }
    return new Promise(function (resolve) {
      api.runtime.sendMessage(message, function (response) {
        resolve(response || { ok: false, reason: 'protocol' });
      });
    });
  }

  /** 显示提示 */
  function showMessage(text, kind) {
    var element = byId('message');
    element.textContent = text || '';
    element.className = 'message' + (kind ? ' ' + kind : '');
  }

  /** 设置按钮忙碌状态 */
  function setBusy(button, busy, label) {
    if (busy) {
      if (!button.dataset.label) {
        button.dataset.label = button.textContent;
      }
      button.disabled = true;
      button.textContent = label || '处理中…';
      return;
    }
    button.disabled = false;
    button.textContent = button.dataset.label || button.textContent;
    delete button.dataset.label;
  }

  /** 更新状态展示 */
  function renderStatus(state) {
    var dot = byId('status-dot');
    var text = byId('status-text');
    var config = state.config || {};
    var health = state.health;
    var isPaired = Boolean(config.paired);
    var online = Boolean(config.connected && health && health.running);
    dot.className = 'status-dot' + (online ? ' ok' : isPaired ? ' warn' : '');
    if (!health) {
      text.textContent = isPaired ? '已配对，应用未运行' : '未配对';
    } else if (!isPaired) {
      text.textContent = '未配对';
    } else if (online) {
      text.textContent = '已连接';
    } else {
      text.textContent = '已配对，连接中';
    }
    var port = config.bridgePort || 17832;
    byId('bridge-address').textContent = health && health.address
      ? health.address
      : 'http://127.0.0.1:' + port;
    byId('extension-id').textContent = config.extensionId || '-';
    byId('port-input').value = String(port);
    byId('auto-intercept').checked = Boolean(config.autoIntercept);
    byId('media-auto-detect').checked = Boolean(config.mediaAutoDetect);
    byId('prefer-native').checked = Boolean(config.preferNative);
    byId('allow-private').checked = Boolean(config.allowPrivate);
    var native = state.native || {};
    byId('native-status').textContent = native.available
      ? native.bridgeAvailable
        ? '可用'
        : '可用，应用未运行'
      : native.lastError || '不可用';
    byId('last-error').textContent = config.lastError || '无';
  }

  /** 刷新授权按钮文案 */
  async function renderPermission() {
    var button = byId('permission-button');
    if (!api.permissions) {
      button.textContent = '当前浏览器不支持可选权限';
      button.disabled = true;
      return;
    }
    try {
      var granted = await api.permissions.contains({ origins: ORIGINS });
      button.textContent = granted ? '已授权站点访问' : '授权站点访问';
    } catch {
      button.textContent = '授权站点访问';
    }
  }

  /** 加载状态 */
  async function loadState() {
    var state = await send({ type: 'state' });
    if (!state.ok) {
      showMessage('无法读取扩展状态', 'error');
      return;
    }
    renderStatus(state);
    await renderPermission();
  }

  /** 配对 */
  async function handlePair() {
    var button = byId('pair-button');
    var code = byId('code-input').value;
    var port = Number(byId('port-input').value);
    setBusy(button, true, '配对中…');
    showMessage('请在下载中心确认配对请求', '');
    try {
      var result = await send({ type: 'pair', code: code, port: port });
      if (result.ok) {
        showMessage('配对成功，已建立连接', 'ok');
        byId('code-input').value = '';
      } else {
        showMessage(result.message || '配对失败：' + (result.reason || '未知原因'), 'error');
      }
    } finally {
      setBusy(button, false);
      await loadState();
    }
  }

  /** 保存设置 */
  async function saveSettings() {
    var result = await send({
      type: 'settings',
      bridgePort: Number(byId('port-input').value),
      autoIntercept: byId('auto-intercept').checked,
      mediaAutoDetect: byId('media-auto-detect').checked,
      preferNative: byId('prefer-native').checked,
      allowPrivate: byId('allow-private').checked,
    });
    if (result.ok) {
      showMessage('设置已保存', 'ok');
      await loadState();
    } else {
      showMessage('保存设置失败', 'error');
    }
  }

  /** 申请可选站点权限 */
  async function handlePermission() {
    var button = byId('permission-button');
    if (!api.permissions) {
      return;
    }
    setBusy(button, true, '请求授权…');
    try {
      var granted = await api.permissions.request({ origins: ORIGINS });
      showMessage(granted ? '已授权站点访问' : '未获得站点权限', granted ? 'ok' : 'error');
    } catch {
      showMessage('授权失败', 'error');
    } finally {
      setBusy(button, false);
      await renderPermission();
    }
  }

  /** 忘记本机配对 */
  async function handleForget() {
    if (!window.confirm('确定要忘记本机配对吗？需要重新输入配对码。')) {
      return;
    }
    var result = await send({ type: 'forget' });
    showMessage(result.ok ? '已清除本机配对' : '操作失败', result.ok ? 'ok' : 'error');
    await loadState();
  }

  byId('pair-button').addEventListener('click', function () {
    void handlePair();
  });
  byId('permission-button').addEventListener('click', function () {
    void handlePermission();
  });
  byId('forget-button').addEventListener('click', function () {
    void handleForget();
  });
  byId('auto-intercept').addEventListener('change', function () {
    void saveSettings();
  });
  byId('media-auto-detect').addEventListener('change', function () {
    void saveSettings();
  });
  byId('prefer-native').addEventListener('change', function () {
    void saveSettings();
  });
  byId('allow-private').addEventListener('change', function () {
    void saveSettings();
  });

  void loadState();
})();
