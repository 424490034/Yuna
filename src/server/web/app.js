(function () {
  'use strict';

  var TAB_KEY = 'yuna.headless.tab';
  var POLL_INTERVAL = 4000;
  var ui = window.YunaUi;
  var api = window.YunaApi;
  var dialogs = window.YunaDialogs;
  var features = window.YunaFeatures;
  var noticeTimer = null;
  var pollTimer = null;
  var pollCount = 0;

  var state = {
    activeTab: 'download',
  };

  var elements = {
    engineStatus: document.getElementById('engine-status'),
    engineText: document.getElementById('engine-text'),
    appAlert: document.getElementById('app-alert'),
    appNotice: document.getElementById('app-notice'),
    refreshAll: document.getElementById('refresh-all'),
    tokenInput: document.getElementById('token'),
    statDownload: document.getElementById('stat-download'),
    statUpload: document.getElementById('stat-upload'),
    statActive: document.getElementById('stat-active'),
    statWaiting: document.getElementById('stat-waiting'),
    statStopped: document.getElementById('stat-stopped'),
    tabs: Array.prototype.slice.call(document.querySelectorAll('.tab[data-tab]')),
    panels: Array.prototype.slice.call(
      document.querySelectorAll('.tab-panel[data-panel]'),
    ),
  };

  /**
   * 设置引擎状态
   * @param kind 状态类型
   * @param text 文本
   */
  function setEngineStatus(kind, text) {
    ui.setStatus(elements.engineStatus, elements.engineText, kind, text);
  }

  /**
   * 显示全局提示
   * @param message 文本
   */
  function notify(message) {
    elements.appNotice.textContent = message;
    elements.appNotice.hidden = false;
    if (noticeTimer) {
      window.clearTimeout(noticeTimer);
    }
    noticeTimer = window.setTimeout(function () {
      elements.appNotice.hidden = true;
      elements.appNotice.textContent = '';
    }, 4000);
  }

  /**
   * 显示全局错误
   * @param message 文本
   */
  function showAlert(message) {
    ui.showError(elements.appAlert, message);
  }

  /**
   * 统一处理请求错误
   * @param error 错误
   * @param element 局部错误容器
   * @param fallback 兜底文本
   */
  function reportError(error, element, fallback) {
    var message = (error && error.message) || fallback;
    if (error && error.status === 401) {
      setEngineStatus('warn', '需要访问令牌');
      showAlert('访问令牌缺失或不正确，请在设置中填写后重试');
    }
    ui.showError(element, message || fallback);
  }

  /**
   * 读取已保存标签页
   * @returns 标签页标识
   */
  function readStoredTab() {
    try {
      return window.localStorage.getItem(TAB_KEY) || 'download';
    } catch (_error) {
      return 'download';
    }
  }

  /**
   * 保存标签页
   * @param tab 标签页标识
   */
  function storeTab(tab) {
    try {
      window.localStorage.setItem(TAB_KEY, tab);
    } catch (_error) {
      return;
    }
  }

  /**
   * 激活标签页
   * @param tab 标签页标识
   * @param options 激活选项
   */
  function setActiveTab(tab, options) {
    var config = options || {};
    var target = features[tab] ? tab : 'download';
    state.activeTab = target;
    elements.tabs.forEach(function (button) {
      var active = button.dataset.tab === target;
      button.classList.toggle('tab--active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    elements.panels.forEach(function (panel) {
      panel.hidden = panel.dataset.panel !== target;
    });
    storeTab(target);
    if (!config.skipActivate && features[target]) {
      features[target].activate();
    }
  }

  /**
   * 加载健康状态
   */
  async function loadHealth() {
    try {
      var health = await api.request('/api/health');
      if (health.engine && health.engine.reachable) {
        setEngineStatus('ok', 'aria2 ' + (health.engine.version || '已连接'));
      } else {
        setEngineStatus(
          'warn',
          (health.engine && health.engine.error) || 'aria2 不可达',
        );
      }
    } catch (_error) {
      setEngineStatus('error', '服务不可用');
    }
  }

  /**
   * 加载全局统计
   */
  async function loadStats() {
    try {
      var payload = await api.request('/api/stats');
      ui.renderStats(elements, payload && payload.stats);
    } catch (error) {
      if (error.status === 401) {
        setEngineStatus('warn', '需要访问令牌');
      }
    }
  }

  /**
   * 刷新全部界面数据
   */
  async function refreshAll() {
    ui.clearError(elements.appAlert);
    await loadHealth();
    var active = features[state.activeTab];
    var jobs = [
      loadStats(),
      features.tasks.refresh(),
      features.notifications.refreshUnread(),
    ];
    if (active && active !== features.tasks) {
      jobs.push(active.refresh());
    }
    await Promise.all(jobs);
  }

  /**
   * 初始化标签页事件
   */
  function initTabs() {
    elements.tabs.forEach(function (button) {
      button.addEventListener('click', function () {
        setActiveTab(button.dataset.tab);
      });
    });
  }

  /**
   * 初始化功能模块
   */
  function initFeatures() {
    var context = {
      api: api,
      ui: ui,
      dialogs: dialogs,
      notify: notify,
      reportError: reportError,
      refreshStats: loadStats,
      refreshTasks: function () {
        return features.tasks.refresh();
      },
      refreshAll: refreshAll,
    };
    Object.keys(features).forEach(function (name) {
      features[name].init(context);
    });
  }

  /**
   * 调度轮询
   */
  function schedulePoll() {
    if (pollTimer) {
      window.clearTimeout(pollTimer);
    }
    pollTimer = window.setTimeout(async function () {
      if (!document.hidden) {
        pollCount += 1;
        await loadHealth();
        await Promise.all([
          loadStats(),
          features.tasks.refresh(),
          features.notifications.refreshUnread(),
        ]);
        if (state.activeTab === 'notifications' && pollCount % 3 === 0) {
          features.notifications.refresh();
        }
      }
      schedulePoll();
    }, POLL_INTERVAL);
  }

  /**
   * 初始化全局事件
   */
  function initGlobalEvents() {
    elements.refreshAll.addEventListener('click', async function () {
      elements.refreshAll.disabled = true;
      try {
        await refreshAll();
        notify('已刷新');
      } finally {
        elements.refreshAll.disabled = false;
      }
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        refreshAll();
      }
    });
  }

  /**
   * 启动应用
   */
  function start() {
    initTabs();
    initFeatures();
    initGlobalEvents();
    var storedTab = readStoredTab();
    setActiveTab(storedTab, { skipActivate: true });
    api.setToken(api.readStoredToken());
    if (elements.tokenInput) {
      elements.tokenInput.value = api.getToken();
    }
    loadHealth();
    Promise.all([
      loadStats(),
      features.tasks.activate(),
      features.notifications.refreshUnread(),
    ]);
    if (state.activeTab !== 'download' && features[state.activeTab]) {
      features[state.activeTab].activate();
    }
    schedulePoll();
  }

  start();
})();
