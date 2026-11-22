(function () {
  'use strict';

  var TAB_KEY = 'yuna.headless.tab';
  var POLL_INTERVAL = 4000;
  var ui = window.YunaUi;
  var api = window.YunaApi;
  var dialogs = window.YunaDialogs;
  var features = window.YunaFeatures;
  var i18n = window.YunaI18n;
  var t = i18n
    ? i18n.t
    : function (value) {
        return value;
      };
  var noticeTimer = null;
  var pollTimer = null;
  var pollCount = 0;

  var state = {
    activeTab: 'download',
    principal: null,
    lastRefresh: null,
  };

  var elements = {
    engineStatus: document.getElementById('engine-status'),
    engineText: document.getElementById('engine-text'),
    appAlert: document.getElementById('app-alert'),
    appNotice: document.getElementById('app-notice'),
    refreshAll: document.getElementById('refresh-all'),
    authGate: document.getElementById('auth-gate'),
    appPage: document.getElementById('app-page'),
    authTokenForm: document.getElementById('auth-token-form'),
    authToken: document.getElementById('auth-token'),
    authTokenSubmit: document.getElementById('auth-token-submit'),
    authLdapSubmit: document.getElementById('auth-ldap-submit'),
    authError: document.getElementById('auth-error'),
    authOidcRow: document.getElementById('auth-oidc-row'),
    authOidcLink: document.getElementById('auth-oidc-link'),
    authLdapForm: document.getElementById('auth-ldap-form'),
    authLdapUsername: document.getElementById('auth-ldap-username'),
    authLdapPassword: document.getElementById('auth-ldap-password'),
    authUser: document.getElementById('auth-user'),
    logoutButton: document.getElementById('logout-button'),
    adminTab: document.getElementById('admin-tab'),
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
      setEngineStatus('warn', t('需要访问令牌'));
      showAlert(t('访问令牌缺失或不正确，请在设置中填写后重试'));
    }
    if (ui.recordResult) {
      ui.recordResult('request', false, message || fallback);
    }
    ui.showError(element, message || fallback);
  }

  /** 判断是否可进入管理页 */
  function canManage() {
    var roles = (state.principal && state.principal.roles) || [];
    return roles.indexOf('operator') >= 0 || roles.indexOf('admin') >= 0;
  }

  /** 显示登录页 */
  function showAuthGate() {
    if (elements.authGate) {
      elements.authGate.hidden = false;
    }
    if (elements.appPage) {
      elements.appPage.hidden = true;
    }
  }

  /** 显示主应用 */
  function showApp() {
    if (elements.authGate) {
      elements.authGate.hidden = true;
    }
    if (elements.appPage) {
      elements.appPage.hidden = false;
    }
    if (elements.authUser && state.principal) {
      elements.authUser.textContent =
        state.principal.displayName ||
        state.principal.username ||
        state.principal.kind ||
        t('已登录');
      elements.authUser.hidden = false;
    }
    if (elements.logoutButton) {
      elements.logoutButton.hidden = false;
    }
    if (elements.adminTab) {
      elements.adminTab.hidden = !canManage();
    }
  }

  /** 加载可用登录方式 */
  async function loadAuthProviders() {
    try {
      var status = await api.authStatus();
      var providers = await api.authProviders();
      var auth = (status && status.auth) || {};
      var available = (providers && providers.providers) || {};
      if (elements.authOidcRow) {
        elements.authOidcRow.hidden = !(auth.oidcEnabled && available.oidc);
      }
      if (elements.authLdapForm) {
        elements.authLdapForm.hidden = !(auth.ldapEnabled && available.ldap);
      }
    } catch (_error) {
      // 登录方式探测失败时保留令牌登录
    }
  }

  /** 检查当前认证状态 */
  async function checkAuth() {
    try {
      var payload = await api.authSession();
      state.principal = payload && payload.principal ? payload.principal : null;
      showApp();
      return true;
    } catch (error) {
      state.principal = null;
      showAuthGate();
      if (error && error.status !== 401) {
        ui.showError(elements.authError, error.message || t('认证失败'));
      }
      await loadAuthProviders();
      return false;
    }
  }

  /** 初始化登录表单 */
  function initAuthForms() {
    if (elements.authOidcLink) {
      var base = api.basePath();
      elements.authOidcLink.href =
        api.withBase('/api/auth/oidc/login') +
        '?returnTo=' +
        encodeURIComponent((base || '') + '/');
    }
    if (elements.authTokenForm) {
      elements.authTokenForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        ui.clearError(elements.authError);
        if (elements.authTokenSubmit) {
          elements.authTokenSubmit.disabled = true;
        }
        try {
          await api.loginOperator(
            elements.authToken ? elements.authToken.value.trim() : '',
          );
          window.location.reload();
        } catch (error) {
          ui.showError(elements.authError, error.message || t('令牌无效或权限不足'));
          if (elements.authTokenSubmit) {
            elements.authTokenSubmit.disabled = false;
          }
        }
      });
    }
    if (elements.authLdapForm) {
      elements.authLdapForm.addEventListener('submit', async function (event) {
        event.preventDefault();
        ui.clearError(elements.authError);
        if (elements.authLdapSubmit) {
          elements.authLdapSubmit.disabled = true;
        }
        try {
          await api.loginLdap(
            elements.authLdapUsername.value.trim(),
            elements.authLdapPassword.value,
          );
          window.location.reload();
        } catch (error) {
          ui.showError(elements.authError, error.message || t('LDAP 登录失败'));
          if (elements.authLdapSubmit) {
            elements.authLdapSubmit.disabled = false;
          }
        }
      });
    }
    if (elements.logoutButton) {
      elements.logoutButton.addEventListener('click', async function () {
        elements.logoutButton.disabled = true;
        try {
          await api.logout();
        } catch (_error) {
          // 退出失败时仍返回登录页
        }
        window.location.reload();
      });
    }
  }

  /**
   * 读取已保存的标签页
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
    if (target === 'admin' && !canManage()) {
      target = 'download';
    }
    state.activeTab = target;
    elements.tabs.forEach(function (button) {
      var active = button.dataset.tab === target;
      button.classList.toggle('tab--active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.setAttribute('tabindex', active ? '0' : '-1');
    });
    elements.panels.forEach(function (panel) {
      panel.hidden = panel.dataset.panel !== target;
      panel.setAttribute('aria-hidden', panel.hidden ? 'true' : 'false');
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
        setEngineStatus('ok', 'aria2 ' + (health.engine.version || t('已连接')));
        if (ui.recordResult) {
          ui.recordResult('health', true, '');
        }
      } else {
        setEngineStatus(
          'warn',
          (health.engine && health.engine.error) || t('aria2 不可达'),
        );
        if (ui.recordResult) {
          ui.recordResult('health', false, 'aria2 unreachable');
        }
      }
    } catch (_error) {
      setEngineStatus('error', t('服务不可用'));
      if (ui.recordResult) {
        ui.recordResult('health', false, 'service unavailable');
      }
    }
  }

  /**
   * 加载全局统计
   */
  async function loadStats() {
    try {
      var payload = await api.request('/api/stats');
      ui.renderStats(elements, payload && payload.stats);
      if (ui.recordResult) {
        ui.recordResult('stats', true, '');
      }
    } catch (error) {
      if (error.status === 401) {
        setEngineStatus('warn', t('需要访问令牌'));
      }
      if (ui.recordResult) {
        ui.recordResult('stats', false, error.message || 'stats failed');
      }
    }
  }

  /**
   * 刷新全部界面数据
   * @returns 刷新结果
   */
  async function refreshAll() {
    ui.clearError(elements.appAlert);
    if (ui.setLoading) {
      ui.setLoading(elements.appPage, true);
    }
    var active = features[state.activeTab];
    var jobs = [
      loadHealth(),
      loadStats(),
      features.tasks.refresh(),
      features.notifications.refreshUnread(),
    ];
    if (active && active !== features.tasks) {
      jobs.push(active.refresh());
    }
    var results = await Promise.allSettled(jobs);
    if (ui.setLoading) {
      ui.setLoading(elements.appPage, false);
    }
    var failures = results.filter(function (item) {
      return item.status === 'rejected';
    });
    state.lastRefresh = {
      ok: failures.length === 0,
      at: Date.now(),
      failures: failures.length,
    };
    if (ui.recordResult) {
      ui.recordResult(
        'refreshAll',
        failures.length === 0,
        failures.length > 0 ? failures.length + ' failed' : '',
      );
    }
    if (failures.length > 0) {
      showAlert(t('部分任务操作失败'));
    }
    return state.lastRefresh;
  }

  /**
   * 初始化标签页事件
   */
  function initTabs() {
    var tablist = document.querySelector('.tabs[role="tablist"]');
    if (tablist) {
      tablist.setAttribute('aria-orientation', 'horizontal');
    }
    elements.panels.forEach(function (panel) {
      if (!panel.id) {
        panel.id = 'panel-' + panel.dataset.panel;
      }
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('tabindex', '0');
    });
    elements.tabs.forEach(function (button) {
      var tab = button.dataset.tab;
      if (!button.id) {
        button.id = 'tab-' + tab;
      }
      var panel = document.getElementById('panel-' + tab);
      if (panel) {
        button.setAttribute('aria-controls', panel.id);
        panel.setAttribute('aria-labelledby', button.id);
      }
      button.addEventListener('click', function () {
        setActiveTab(tab);
      });
      button.addEventListener('keydown', function (event) {
        var keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
        if (keys.indexOf(event.key) < 0) {
          return;
        }
        var tabs = elements.tabs.filter(function (item) {
          return !item.hidden && !item.disabled;
        });
        if (tabs.length === 0) {
          return;
        }
        event.preventDefault();
        var index = tabs.indexOf(button);
        var next = index;
        if (event.key === 'Home') {
          next = 0;
        } else if (event.key === 'End') {
          next = tabs.length - 1;
        } else if (event.key === 'ArrowRight') {
          next = (index + 1) % tabs.length;
        } else {
          next = (index - 1 + tabs.length) % tabs.length;
        }
        var target = tabs[next];
        target.focus();
        setActiveTab(target.dataset.tab);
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
      if (ui.setLoading) {
        ui.setLoading(elements.refreshAll, true);
      }
      try {
        var result = await refreshAll();
        notify(result.ok ? t('已刷新') : t('部分任务操作失败'));
      } catch (error) {
        reportError(error, elements.appAlert, t('部分任务操作失败'));
      } finally {
        elements.refreshAll.disabled = false;
        if (ui.setLoading) {
          ui.setLoading(elements.refreshAll, false);
        }
      }
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) {
        refreshAll();
      }
    });
    window.addEventListener('yuna:locale-changed', function () {
      if (!state.principal) {
        return;
      }
      void refreshAll();
    });
  }

  /**
   * 启动应用
   */
  async function start() {
    try {
      initAuthForms();
      if (!(await checkAuth())) {
        return;
      }
      initTabs();
      initFeatures();
      initGlobalEvents();
      var storedTab = readStoredTab();
      setActiveTab(storedTab, { skipActivate: true });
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
    } catch (error) {
      reportError(error, elements.appAlert, t('服务不可用'));
    }
  }

  void start();
})();
