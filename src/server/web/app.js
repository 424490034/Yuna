(function () {
  'use strict';

  var TOKEN_KEY = 'yuna.headless.token';
  var POLL_INTERVAL = 4000;
  var ui = window.YunaUi;
  var state = {
    token: '',
    pollTimer: null,
  };

  var elements = {
    engineStatus: document.getElementById('engine-status'),
    engineText: document.getElementById('engine-text'),
    tokenForm: document.getElementById('token-form'),
    tokenInput: document.getElementById('token'),
    tokenSubmit: document.getElementById('token-submit'),
    addForm: document.getElementById('add-form'),
    addSubmit: document.getElementById('add-submit'),
    uris: document.getElementById('uris'),
    dir: document.getElementById('dir'),
    out: document.getElementById('out'),
    error: document.getElementById('error'),
    empty: document.getElementById('empty'),
    table: document.getElementById('tasks-table'),
    tbody: document.getElementById('tasks-body'),
    pauseAll: document.getElementById('pause-all'),
    resumeAll: document.getElementById('resume-all'),
    clearStopped: document.getElementById('clear-stopped'),
    refresh: document.getElementById('refresh'),
    statDownload: document.getElementById('stat-download'),
    statUpload: document.getElementById('stat-upload'),
    statActive: document.getElementById('stat-active'),
    statWaiting: document.getElementById('stat-waiting'),
    statStopped: document.getElementById('stat-stopped'),
  };

  function readStoredToken() {
    try {
      return window.localStorage.getItem(TOKEN_KEY) || '';
    } catch (_error) {
      return '';
    }
  }

  function storeToken(token) {
    try {
      if (token) {
        window.localStorage.setItem(TOKEN_KEY, token);
      } else {
        window.localStorage.removeItem(TOKEN_KEY);
      }
    } catch (_error) {
      return;
    }
  }

  function setStatus(kind, text) {
    ui.setStatus(elements.engineStatus, elements.engineText, kind, text);
  }

  function showError(message) {
    ui.showError(elements.error, message);
  }

  function clearError() {
    ui.clearError(elements.error);
  }

  async function api(path, options) {
    var requestOptions = options || {};
    var headers = Object.assign(
      { 'Content-Type': 'application/json' },
      requestOptions.headers || {},
    );
    if (state.token) {
      headers.Authorization = 'Bearer ' + state.token;
    }

    var response = await fetch(path, {
      method: requestOptions.method || 'GET',
      headers: headers,
      body: requestOptions.body,
    });
    var text = await response.text();
    var payload = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch (_error) {
        throw new Error('服务返回了非法响应');
      }
    }
    if (!response.ok) {
      var message =
        (payload && payload.error && payload.error.message) ||
        '请求失败（' + response.status + '）';
      var error = new Error(message);
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  async function loadHealth() {
    try {
      var health = await api('/api/health');
      if (health.engine && health.engine.reachable) {
        setStatus('ok', 'aria2 ' + (health.engine.version || '已连接'));
      } else {
        var reason =
          (health.engine && health.engine.error) || 'aria2 不可达';
        setStatus('warn', reason);
      }
      return health;
    } catch (_error) {
      setStatus('error', '服务不可用');
      return null;
    }
  }

  async function loadConfig() {
    try {
      var config = await api('/api/config');
      if (config.download && config.download.defaultDir) {
        elements.dir.placeholder = config.download.defaultDir;
      }
    } catch (error) {
      if (error.status === 401) {
        setStatus('warn', '需要访问令牌');
      }
    }
  }

  async function runTaskAction(gid, action, button) {
    clearError();
    var original = button.textContent;
    var path = '/api/tasks/' + encodeURIComponent(gid);
    var method = 'POST';
    if (action === 'remove') {
      method = 'DELETE';
    } else {
      path += '/' + action;
    }

    button.disabled = true;
    button.textContent = '处理中';
    try {
      await api(path, { method: method });
      await Promise.all([loadTasks(), loadStats()]);
    } catch (error) {
      showError(error.message || '任务操作失败');
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  }

  async function runGlobalAction(path, button) {
    clearError();
    var original = button.textContent;
    button.disabled = true;
    button.textContent = '处理中';
    try {
      await api(path, { method: 'POST' });
      await Promise.all([loadTasks(), loadStats()]);
    } catch (error) {
      showError(error.message || '任务操作失败');
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  }

  var taskHandlers = {
    pause: function (gid, button) {
      runTaskAction(gid, 'pause', button);
    },
    resume: function (gid, button) {
      runTaskAction(gid, 'resume', button);
    },
    remove: function (gid, button) {
      runTaskAction(gid, 'remove', button);
    },
  };

  async function loadStats() {
    try {
      var payload = await api('/api/stats');
      ui.renderStats(elements, payload && payload.stats);
    } catch (error) {
      if (error.status === 401) {
        setStatus('warn', '需要访问令牌');
      }
    }
  }

  async function loadTasks() {
    try {
      var payload = await api('/api/tasks');
      ui.renderTasks(elements, payload && payload.tasks, taskHandlers);
      clearError();
    } catch (error) {
      elements.empty.hidden = true;
      elements.table.hidden = true;
      if (error.status === 401) {
        setStatus('warn', '需要访问令牌');
        showError('访问令牌缺失或不正确，请在上方填写后重试');
        return;
      }
      showError(error.message || '加载任务失败');
    }
  }

  async function refreshAll() {
    await loadHealth();
    await Promise.all([loadConfig(), loadTasks(), loadStats()]);
  }

  function schedulePoll() {
    if (state.pollTimer) {
      window.clearTimeout(state.pollTimer);
    }
    state.pollTimer = window.setTimeout(async function () {
      if (!document.hidden) {
        await loadHealth();
        await Promise.all([loadTasks(), loadStats()]);
      }
      schedulePoll();
    }, POLL_INTERVAL);
  }

  elements.tokenForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    state.token = elements.tokenInput.value.trim();
    storeToken(state.token);
    elements.tokenSubmit.disabled = true;
    elements.tokenSubmit.textContent = '连接中';
    try {
      await refreshAll();
    } finally {
      elements.tokenSubmit.disabled = false;
      elements.tokenSubmit.textContent = '保存并连接';
    }
  });

  elements.addForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    clearError();
    var uris = elements.uris.value
      .split('\n')
      .map(function (line) {
        return line.trim();
      })
      .filter(function (line) {
        return line.length > 0;
      });
    if (uris.length === 0) {
      showError('请至少填写一个下载地址');
      return;
    }

    var body = { uris: uris };
    var dir = elements.dir.value.trim();
    var out = elements.out.value.trim();
    if (dir) {
      body.dir = dir;
    }
    if (out) {
      body.out = out;
    }

    elements.addSubmit.disabled = true;
    elements.addSubmit.textContent = '添加中';
    try {
      await api('/api/tasks', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      elements.uris.value = '';
      elements.out.value = '';
      await Promise.all([loadTasks(), loadStats()]);
    } catch (error) {
      if (error.status === 401) {
        setStatus('warn', '需要访问令牌');
      }
      showError(error.message || '添加任务失败');
    } finally {
      elements.addSubmit.disabled = false;
      elements.addSubmit.textContent = '开始下载';
    }
  });

  elements.pauseAll.addEventListener('click', function () {
    runGlobalAction('/api/tasks/pause-all', elements.pauseAll);
  });

  elements.resumeAll.addEventListener('click', function () {
    runGlobalAction('/api/tasks/resume-all', elements.resumeAll);
  });

  elements.clearStopped.addEventListener('click', function () {
    runGlobalAction('/api/tasks/clear-stopped', elements.clearStopped);
  });

  elements.refresh.addEventListener('click', async function () {
    elements.refresh.disabled = true;
    try {
      await refreshAll();
    } finally {
      elements.refresh.disabled = false;
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) {
      refreshAll();
    }
  });

  state.token = readStoredToken();
  elements.tokenInput.value = state.token;
  refreshAll();
  schedulePoll();
})();
