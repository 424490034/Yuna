(function () {
  'use strict';

  var api = globalThis.browser || globalThis.chrome;
  var ORIGINS = ['http://*/*', 'https://*/*'];
  var currentTakeover = null;
  /** 用户是否手动改过本地桥端口（状态刷新不得覆盖，否则会提交到错误实例） */
  var portTouched = false;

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
    // info 状态刷新只回填未被用户改过的端口：否则会把刚填的端口冲回默认值，
    // info 配对请求随之打到另一个 Yuna 实例并报「没有进行中的配对会话」
    if (!portTouched) {
      byId('port-input').value = String(port);
    }
    var takeover = config.takeover || currentTakeover || {};
    currentTakeover = takeover;
    byId('auto-intercept').checked = Boolean(takeover.enabled);
    byId('download-mode').value = takeover.downloadMode || 'direct';
    var rules = globalThis.YunaTakeover.readRuleSettings(takeover);
    byId('min-size-mb').value = String(rules.minSizeMB || 0);
    byId('denylist').value = rules.denylist.join('\n');
    byId('unknown-size-action').value =
      takeover.unknownSizeAction || 'chrome';
    byId('default-action').value = takeover.defaultAction || 'motrix';
    byId('media-auto-detect').checked = Boolean(config.mediaAutoDetect);
    byId('prefer-native').checked = Boolean(config.preferNative);
    byId('allow-private').checked = Boolean(config.allowPrivate);
    var native = state.native || {};
    byId('native-status').textContent = native.available
      ? native.bridgeAvailable
        ? '可用'
        : '可用，应用未运行'
      : native.lastError || '不可用';
    // info 安全通道诊断：区分已连接/版本不匹配/连接中/未连接原因，便于用户自救
    var socketStatus = state.socket || {};
    byId('ws-status').textContent = socketStatus.connected
      ? '已连接' + (socketStatus.port ? ' : ' + socketStatus.port : '')
      : socketStatus.protocolMismatch
        ? '协议不匹配，请升级 Yuna'
        : socketStatus.lastError
          ? '未连接：' + socketStatus.lastError
          : isPaired
            ? '连接中'
            : '未配对';
    byId('remote-url-input').value = config.remoteUrl || '';
    byId('remote-status').textContent = config.remoteConnected
      ? '已连接'
      : config.remoteCredential
        ? '已配对，未连接'
        : config.remoteUrl
          ? '未配对'
          : '未配置';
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

  /** 渲染 IDE 浏览器控制状态 */
  function renderRelay(relay) {
    var status = byId('relay-status');
    if (!relay || !relay.available) {
      status.textContent = '当前浏览器不支持 IDE 控制';
      byId('relay-port-input').disabled = true;
      byId('relay-token-input').disabled = true;
      byId('relay-save-button').disabled = true;
      return;
    }
    status.textContent = relay.connected
      ? '已连接'
      : relay.hasToken
        ? '已配置，等待连接'
        : '未配置';
    byId('relay-port-input').value = String(relay.port || 9224);
    byId('relay-token-input').placeholder = relay.hasToken
      ? '已设置，留空保持不变'
      : '可留空';
  }

  /** 加载 IDE 浏览器控制状态 */
  async function loadRelay() {
    var response = await send({ type: 'relay:state' });
    if (response.ok) {
      renderRelay(response.relay);
    }
  }

  /** 保存 IDE 浏览器控制设置 */
  async function saveRelaySettings() {
    var button = byId('relay-save-button');
    var token = byId('relay-token-input').value;
    setBusy(button, true, '保存中…');
    try {
      var response = await send({
        type: 'relay:settings',
        relay: {
          port: Number(byId('relay-port-input').value),
          ...(token ? { token: token } : {}),
        },
      });
      showMessage(
        response.ok ? 'IDE 连接设置已保存' : '保存失败：' + (response.message || ''),
        response.ok ? 'ok' : 'error',
      );
    } finally {
      setBusy(button, false);
      await loadRelay();
    }
  }

  /** 格式化字节 */
  function formatBytes(value) {
    var size = Number(value) || 0;
    if (size < 1024) {
      return size + ' B';
    }
    var units = ['KB', 'MB', 'GB', 'TB'];
    var index = -1;
    do {
      size /= 1024;
      index += 1;
    } while (size >= 1024 && index < units.length - 1);
    return size.toFixed(1) + ' ' + units[index];
  }

  /** 渲染远程任务列表 */
  function renderRemoteTasks(tasks) {
    var list = byId('remote-task-list');
    list.textContent = '';
    if (!tasks || tasks.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = '\u6682\u65E0\u4EFB\u52A1';
      list.appendChild(empty);
      return;
    }
    tasks.forEach(function (task) {
      var row = document.createElement('div');
      row.className = 'remote-task-row';

      var head = document.createElement('div');
      head.className = 'remote-task-head';
      var name = document.createElement('span');
      name.className = 'remote-task-name';
      name.textContent = task.name || task.id;
      var status = document.createElement('span');
      status.className = 'remote-task-status';
      status.textContent = task.status || 'unknown';
      head.appendChild(name);
      head.appendChild(status);

      var meta = document.createElement('div');
      meta.className = 'remote-task-meta';
      meta.textContent =
        formatBytes(task.bytesDone) +
        ' / ' +
        formatBytes(task.bytesTotal) +
        (task.speedBps ? ' · ' + formatBytes(task.speedBps) + '/s' : '');

      var progress = document.createElement('progress');
      progress.className = 'remote-task-progress';
      progress.max = 1;
      progress.value = Math.max(
        0,
        Math.min(1, Number(task.progress) || 0),
      );

      var actions = document.createElement('div');
      actions.className = 'remote-task-actions';
      var running =
        task.status === 'downloading' || task.status === 'queued';
      if (running) {
        actions.appendChild(
          createRemoteTaskButton('暂停', 'pause', task.id),
        );
      }
      if (task.status === 'paused') {
        actions.appendChild(
          createRemoteTaskButton('继续', 'resume', task.id),
        );
      }
      actions.appendChild(
        createRemoteTaskButton('删除', 'remove', task.id),
      );

      row.appendChild(head);
      row.appendChild(meta);
      row.appendChild(progress);
      row.appendChild(actions);
      list.appendChild(row);
    });
  }

  /** 创建远程任务操作按钮 */
  function createRemoteTaskButton(label, action, taskId) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'secondary';
    button.textContent = label;
    button.addEventListener('click', function () {
      void runRemoteTaskAction(action, taskId, button);
    });
    return button;
  }

  /** 执行远程任务操作 */
  async function runRemoteTaskAction(action, taskId, button) {
    setBusy(button, true, '处理中…');
    try {
      var response = await send({
        type: 'tasks',
        action: action,
        taskId: taskId,
      });
      if (!response.ok) {
        showMessage(
          response.message || '远程任务操作失败',
          'error',
        );
      } else {
        await loadRemoteTasks();
      }
    } finally {
      setBusy(button, false);
    }
  }

  /** 加载远程任务 */
  async function loadRemoteTasks() {
    var card = byId('remote-tasks-card');
    var title = card.querySelector('h2');
    if (title) {
      title.textContent = '\u4EFB\u52A1';
    }
    var response = await send({ type: 'tasks', action: 'list' });
    if (!response.ok) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    renderRemoteTasks(response.tasks || []);
  }

  /** 当前页面地址 */
  var currentPageUrl = '';

  /** 渲染页面资源 */
  function renderPageResources(items, pageUrl) {
    currentPageUrl = pageUrl || '';
    var list = byId('page-resource-list');
    list.textContent = '';
    if (!items || items.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = '未发现可下载资源';
      list.appendChild(empty);
      byId('page-submit-button').hidden = true;
      return;
    }
    items.forEach(function (url) {
      var label = document.createElement('label');
      label.className = 'resource-item';
      var checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.value = url;
      var text = document.createElement('span');
      text.textContent = url;
      label.appendChild(checkbox);
      label.appendChild(text);
      list.appendChild(label);
    });
    byId('page-submit-button').hidden = false;
  }

  /** 扫描当前页资源 */
  async function scanPageResources() {
    var button = byId('page-scan-button');
    setBusy(button, true, '扫描中…');
    try {
      var response = await send({ type: 'page-resources', action: 'scan' });
      if (!response.ok) {
        showMessage(response.message || '扫描失败', 'error');
        return;
      }
      renderPageResources(response.items, response.pageUrl);
    } finally {
      setBusy(button, false);
    }
  }

  /** 提交选中页面资源 */
  async function submitPageResources() {
    var list = byId('page-resource-list');
    var urls = Array.prototype.slice
      .call(list.querySelectorAll('input[type="checkbox"]'))
      .filter(function (input) {
        return input.checked;
      })
      .map(function (input) {
        return input.value;
      });
    if (urls.length === 0) {
      showMessage('请选择至少一个资源', 'error');
      return;
    }
    var button = byId('page-submit-button');
    setBusy(button, true, '提交中…');
    try {
      var response = await send({
        type: 'page-resources',
        action: 'submit',
        urls: urls,
        pageUrl: currentPageUrl,
      });
      if (!response.ok) {
        showMessage(
          '提交完成：成功 ' +
            response.accepted +
            '，失败 ' +
            response.failed,
          'error',
        );
      } else {
        showMessage('已提交 ' + response.accepted + ' 个资源', 'ok');
      }
    } finally {
      setBusy(button, false);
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
    await loadRelay();
    if (state.config && (state.config.remoteConnected || state.config.paired)) {
      await loadRemoteTasks();
    } else {
      byId('remote-tasks-card').hidden = true;
    }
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

  /** 远程配对 */
  async function handleRemotePair() {
    var button = byId('remote-pair-button');
    var remoteUrl = byId('remote-url-input').value.trim();
    var code = byId('remote-code-input').value;
    setBusy(button, true, '配对中…');
    showMessage('正在建立远程安全通道…', '');
    try {
      var result = await send({
        type: 'remote-pair',
        remoteUrl: remoteUrl,
        code: code,
      });
      if (result.ok) {
        showMessage('远程配对成功，已重连', 'ok');
        byId('remote-code-input').value = '';
      } else {
        showMessage(result.message || '远程配对失败', 'error');
      }
    } finally {
      setBusy(button, false);
      await loadState();
    }
  }

  /** 忘记远程配对 */
  async function handleRemoteForget() {
    var result = await send({ type: 'remote-forget' });
    showMessage(result.ok ? '已清除远程配对' : '清除失败', result.ok ? 'ok' : 'error');
    await loadState();
  }

  /** 保存设置 */
  async function saveSettings() {
    var enabled = byId('auto-intercept').checked;
    var consentAckVersion =
      currentTakeover && currentTakeover.consentAckVersion
        ? currentTakeover.consentAckVersion
        : 0;
    if (enabled && consentAckVersion < 1) {
      var accepted = window.confirm(
        '接管下载时可能需要读取目标站点 Cookie，并交给 Yuna 下载中心。是否继续？',
      );
      if (!accepted) {
        byId('auto-intercept').checked = false;
        enabled = false;
      } else {
        consentAckVersion = 1;
      }
    }
    var denylist = byId('denylist')
      .value.split(/\r?\n/)
      .map(function (item) {
        return item.trim().replace(/^\.+/, '').toLowerCase();
      })
      .filter(function (item, index, list) {
        return item && list.indexOf(item) === index;
      });
    var minSizeMB = Math.max(0, Number(byId('min-size-mb').value) || 0);
    var takeover = {
      enabled: enabled,
      downloadMode: byId('download-mode').value,
      consentAckVersion: consentAckVersion,
      defaultAction: byId('default-action').value,
      unknownSizeAction: byId('unknown-size-action').value,
      rules: globalThis.YunaTakeover.buildRules(minSizeMB, denylist),
    };
    var result = await send({
      type: 'settings',
      bridgePort: Number(byId('port-input').value),
      takeover: takeover,
      autoIntercept: enabled,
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

  /** 记录用户手动修改本地桥端口（E2E fill 也会派发 input/change） */
  function markPortTouched() {
    portTouched = true;
  }
  byId('port-input').addEventListener('input', markPortTouched);
  byId('port-input').addEventListener('change', markPortTouched);
  byId('pair-button').addEventListener('click', function () {
    void handlePair();
  });
  byId('relay-save-button').addEventListener('click', function () {
    void saveRelaySettings();
  });
  byId('page-scan-button').addEventListener('click', function () {
    void scanPageResources();
  });
  byId('page-submit-button').addEventListener('click', function () {
    void submitPageResources();
  });
  byId('remote-tasks-refresh').addEventListener('click', function () {
    void loadRemoteTasks();
  });
  byId('permission-button').addEventListener('click', function () {
    void handlePermission();
  });
  byId('remote-pair-button').addEventListener('click', function () {
    void handleRemotePair();
  });
  byId('remote-forget-button').addEventListener('click', function () {
    void handleRemoteForget();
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
  byId('download-mode').addEventListener('change', function () {
    void saveSettings();
  });
  byId('min-size-mb').addEventListener('change', function () {
    void saveSettings();
  });
  byId('denylist').addEventListener('change', function () {
    void saveSettings();
  });
  byId('unknown-size-action').addEventListener('change', function () {
    void saveSettings();
  });
  byId('default-action').addEventListener('change', function () {
    void saveSettings();
  });

  void loadState();
})();
