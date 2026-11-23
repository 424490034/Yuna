(function (global) {
  'use strict';

  var ctx = null;
  var ui = null;
  var elements = null;
  var items = [];
  var total = 0;
  var loading = false;

  /** 默认通知偏好 */
  var DEFAULT_PREFERENCES = {
    enabled: true,
    taskComplete: true,
    taskError: true,
    system: true,
    plugin: true,
    silent: false,
    durationSec: 5,
    silentHours: { enabled: false, start: '22:00', end: '07:00' },
    unreadPolicy: { byDefault: true, silentUnread: true },
  };
  /** 聚合时长下限（秒） */
  var MIN_DURATION_SEC = 1;
  /** 聚合时长上限（秒） */
  var MAX_DURATION_SEC = 86400;
  /** 合法 HH:mm 时间 */
  var CLOCK_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

  /**
   * 创建通知条目
   * @param record 通知记录
   * @returns 条目元素
   */
  function buildNotificationItem(record) {
    var item = ui.el(
      'article',
      'notice-item' + (record.isRead ? '' : ' notice-item--unread'),
    );
    var head = ui.el('div', 'notice-item__head');
    var titleWrap = ui.el('div', 'notice-item__title-wrap');
    titleWrap.appendChild(
      ui.el('h3', 'notice-item__title', record.title || '通知'),
    );
    var meta = ui.el('div', 'record__meta');
    meta.appendChild(ui.badge(ui.notificationCategoryText(record.category)));
    meta.appendChild(
      ui.badge(
        ui.notificationSeverityText(record.severity),
        record.severity === 'error'
          ? 'badge badge--error'
          : record.severity === 'warning'
            ? 'badge badge--warn'
            : 'badge',
      ),
    );
    meta.appendChild(ui.el('span', 'record__meta-text', ui.formatTime(record.createTime)));
    if (!record.isRead) {
      meta.appendChild(ui.badge('未读', 'badge badge--warn'));
    }
    if (record.silent) {
      meta.appendChild(ui.badge('静默', 'badge'));
    }
    titleWrap.appendChild(meta);
    head.appendChild(titleWrap);
    item.appendChild(head);

    if (record.body) {
      item.appendChild(ui.el('p', 'notice-item__body', record.body));
    }
    if (record.gid) {
      item.appendChild(ui.el('p', 'notice-item__gid', '任务 GID：' + record.gid));
    }

    var actions = ui.el('div', 'row-actions');
    if (!record.isRead) {
      actions.appendChild(
        ui.actionButton(
          '标记已读',
          'button--ghost button--sm',
          'read',
          '',
          { id: String(record.id) },
        ),
      );
    }
    actions.appendChild(
      ui.actionButton('删除', 'button--danger button--sm', 'delete', '', {
        id: String(record.id),
      }),
    );
    item.appendChild(actions);
    return item;
  }

  /**
   * 填充通知偏好表单
   * @param settings 通知设置
   */
  function applyPreferences(settings) {
    var value = settings || {};
    elements.prefEnabled.checked =
      typeof value.enabled === 'boolean'
        ? value.enabled
        : DEFAULT_PREFERENCES.enabled;
    elements.prefTaskComplete.checked =
      typeof value.taskComplete === 'boolean'
        ? value.taskComplete
        : DEFAULT_PREFERENCES.taskComplete;
    elements.prefTaskError.checked =
      typeof value.taskError === 'boolean'
        ? value.taskError
        : DEFAULT_PREFERENCES.taskError;
    elements.prefSystem.checked =
      typeof value.system === 'boolean'
        ? value.system
        : DEFAULT_PREFERENCES.system;
    elements.prefPlugin.checked =
      typeof value.plugin === 'boolean'
        ? value.plugin
        : DEFAULT_PREFERENCES.plugin;
    elements.prefSilent.checked =
      typeof value.silent === 'boolean'
        ? value.silent
        : DEFAULT_PREFERENCES.silent;
    var duration = Number(value.durationSec);
    elements.prefDuration.value =
      Number.isInteger(duration) &&
      duration >= MIN_DURATION_SEC &&
      duration <= MAX_DURATION_SEC
        ? String(duration)
        : String(DEFAULT_PREFERENCES.durationSec);
    var silentHours = value.silentHours || {};
    elements.prefSilentHoursEnabled.checked =
      typeof silentHours.enabled === 'boolean'
        ? silentHours.enabled
        : DEFAULT_PREFERENCES.silentHours.enabled;
    elements.prefSilentHoursStart.value = CLOCK_PATTERN.test(
      silentHours.start,
    )
      ? silentHours.start
      : DEFAULT_PREFERENCES.silentHours.start;
    elements.prefSilentHoursEnd.value = CLOCK_PATTERN.test(silentHours.end)
      ? silentHours.end
      : DEFAULT_PREFERENCES.silentHours.end;
    var unreadPolicy = value.unreadPolicy || {};
    elements.prefUnreadByDefault.checked =
      typeof unreadPolicy.byDefault === 'boolean'
        ? unreadPolicy.byDefault
        : DEFAULT_PREFERENCES.unreadPolicy.byDefault;
    elements.prefSilentUnread.checked =
      typeof unreadPolicy.silentUnread === 'boolean'
        ? unreadPolicy.silentUnread
        : DEFAULT_PREFERENCES.unreadPolicy.silentUnread;
  }

  /**
   * 加载通知偏好
   * @param options 加载选项
   */
  async function loadPreferences(options) {
    var config = options || {};
    if (!config.silent) {
      ui.clearError(elements.prefErrorBox);
    }
    try {
      var payload = await ctx.api.request('/api/settings');
      var settings = payload && payload.settings ? payload.settings : {};
      applyPreferences(settings.notifications);
    } catch (error) {
      ctx.reportError(error, elements.prefErrorBox, '加载通知偏好失败');
    }
  }

  /**
   * 保存通知偏好
   * @param event 表单事件
   */
  async function savePreferences(event) {
    event.preventDefault();
    ui.clearError(elements.prefErrorBox);
    var durationSec = Number(elements.prefDuration.value);
    if (
      !Number.isInteger(durationSec) ||
      durationSec < MIN_DURATION_SEC ||
      durationSec > MAX_DURATION_SEC
    ) {
      ui.showError(
        elements.prefErrorBox,
        '聚合时长需为 ' +
          MIN_DURATION_SEC +
          ' 到 ' +
          MAX_DURATION_SEC +
          ' 的整数',
      );
      return;
    }
    var silentStart = elements.prefSilentHoursStart.value.trim();
    var silentEnd = elements.prefSilentHoursEnd.value.trim();
    if (
      !CLOCK_PATTERN.test(silentStart) ||
      !CLOCK_PATTERN.test(silentEnd)
    ) {
      ui.showError(elements.prefErrorBox, '静默时段必须为 HH:mm 时间');
      return;
    }
    var idleText = elements.prefSave.textContent;
    elements.prefSave.disabled = true;
    elements.prefSave.textContent = '保存中';
    try {
      var payload = await ctx.api.request('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          notifications: {
            enabled: elements.prefEnabled.checked,
            taskComplete: elements.prefTaskComplete.checked,
            taskError: elements.prefTaskError.checked,
            system: elements.prefSystem.checked,
            plugin: elements.prefPlugin.checked,
            silent: elements.prefSilent.checked,
            durationSec: durationSec,
            silentHours: {
              enabled: elements.prefSilentHoursEnabled.checked,
              start: silentStart,
              end: silentEnd,
            },
            unreadPolicy: {
              byDefault: elements.prefUnreadByDefault.checked,
              silentUnread: elements.prefSilentUnread.checked,
            },
          },
        }),
      });
      if (payload && payload.settings) {
        applyPreferences(payload.settings.notifications);
      }
      ctx.notify('通知偏好已保存');
      await Promise.all([loadNotifications(true), refreshUnread()]);
    } catch (error) {
      ctx.reportError(error, elements.prefErrorBox, '保存通知偏好失败');
    } finally {
      elements.prefSave.disabled = false;
      elements.prefSave.textContent = idleText;
    }
  }

  /**
   * 渲染通知列表
   */
  function renderNotifications() {
    elements.body.textContent = '';
    elements.empty.hidden = items.length > 0;
    items.forEach(function (record) {
      elements.body.appendChild(buildNotificationItem(record));
    });
    elements.loadMore.hidden = items.length >= total;
    elements.loadMore.disabled = loading;
  }

  /**
   * 刷新未读数量
   */
  async function refreshUnread() {
    try {
      var payload = await ctx.api.request('/api/notifications/unread-count');
      var unread = payload && typeof payload.unread === 'number' ? payload.unread : 0;
      elements.unreadCount.textContent = '未读 ' + unread;
    } catch (error) {
      if (error.status !== 401) {
        elements.unreadCount.textContent = '未读 --';
      }
    }
  }

  /**
   * 加载通知列表
   * @param reset 是否重置分页
   */
  async function loadNotifications(reset) {
    if (loading) {
      return;
    }
    loading = true;
    ui.clearError(elements.error);
    if (reset) {
      items = [];
      total = 0;
      elements.body.textContent = '';
    }
    var query = ['offset=' + (reset ? 0 : items.length), 'limit=20'];
    if (elements.unreadOnly.checked) {
      query.push('unread=1');
    }
    if (elements.category.value) {
      query.push('category=' + encodeURIComponent(elements.category.value));
    }
    if (elements.silence.value) {
      query.push('silence=' + encodeURIComponent(elements.silence.value));
    }
    elements.loadMore.disabled = true;
    elements.refresh.disabled = true;
    try {
      var payload = await ctx.api.request('/api/notifications?' + query.join('&'));
      var page =
        payload && Array.isArray(payload.notifications)
          ? payload.notifications
          : [];
      items = items.concat(page);
      total =
        payload && typeof payload.total === 'number' ? payload.total : items.length;
      var unread = payload && typeof payload.unread === 'number' ? payload.unread : 0;
      elements.unreadCount.textContent = '未读 ' + unread;
      renderNotifications();
      if (payload && payload.degraded) {
        ui.showError(elements.error, '通知存储已降级，当前展示可能不完整');
      }
    } catch (error) {
      ctx.reportError(error, elements.error, '加载通知失败');
      elements.empty.hidden = items.length > 0;
    } finally {
      loading = false;
      elements.loadMore.disabled = false;
      elements.refresh.disabled = false;
      renderNotifications();
    }
  }

  /**
   * 执行通知操作
   * @param action 操作
   * @param id 通知主键
   */
  async function runAction(action, id) {
    ui.clearError(elements.error);
    if (!id) {
      return;
    }
    try {
      if (action === 'read') {
        await ctx.api.request('/api/notifications/' + encodeURIComponent(id) + '/read', {
          method: 'POST',
        });
      } else if (action === 'delete') {
        await ctx.api.request('/api/notifications/' + encodeURIComponent(id), {
          method: 'DELETE',
        });
      }
      await Promise.all([loadNotifications(true), refreshUnread()]);
    } catch (error) {
      ctx.reportError(error, elements.error, '通知操作失败');
    }
  }

  /**
   * 执行全部标记已读
   * @param button 触发按钮
   */
  async function readAll(button) {
    ui.clearError(elements.error);
    var idleText = button.textContent;
    button.disabled = true;
    button.textContent = '处理中';
    try {
      var result = await ctx.api.request('/api/notifications/read-all', {
        method: 'POST',
      });
      ctx.notify('已标记 ' + ((result && result.updated) || 0) + ' 条通知为已读');
      await Promise.all([loadNotifications(true), refreshUnread()]);
    } catch (error) {
      ctx.reportError(error, elements.error, '标记通知已读失败');
    } finally {
      button.disabled = false;
      button.textContent = idleText;
    }
  }

  /**
   * 清空通知
   * @param button 触发按钮
   */
  async function clearAll(button) {
    ui.clearError(elements.error);
    await ctx.dialogs.confirm(
      '清空操作按静默范围删除全部通知，分类筛选不参与清空。是否继续？',
      {
        confirmLabel: '清空通知',
        loadingLabel: '清空中',
        danger: true,
        failureMessage: '清空通知失败',
        run: async function () {
          var idleText = button.textContent;
          button.disabled = true;
          button.textContent = '处理中';
          try {
            var query = [];
            if (
              elements.silence.value &&
              elements.silence.value !== 'exclude'
            ) {
              query.push('includeSilent=1');
            }
            var suffix = query.length > 0 ? '?' + query.join('&') : '';
            var result = await ctx.api.request('/api/notifications' + suffix, {
              method: 'DELETE',
            });
            ctx.notify(
              '已删除 ' + ((result && result.deleted) || 0) + ' 条通知',
            );
            await Promise.all([loadNotifications(true), refreshUnread()]);
          } finally {
            button.disabled = false;
            button.textContent = idleText;
          }
        },
      },
    );
  }

  /**
   * 初始化通知功能
   * @param context 应用上下文
   */
  function init(context) {
    ctx = context;
    ui = context.ui;
    elements = {
      refresh: document.getElementById('notifications-refresh'),
      readAll: document.getElementById('notifications-read-all'),
      clear: document.getElementById('notifications-clear'),
      unreadCount: document.getElementById('notifications-unread-count'),
      unreadOnly: document.getElementById('notifications-unread-only'),
      category: document.getElementById('notifications-category'),
      silence: document.getElementById('notifications-silence'),
      body: document.getElementById('notifications-body'),
      empty: document.getElementById('notifications-empty'),
      error: document.getElementById('notifications-error'),
      loadMore: document.getElementById('notifications-load-more'),
      prefForm: document.getElementById('notifications-pref-form'),
      prefEnabled: document.getElementById('notifications-pref-enabled'),
      prefTaskComplete: document.getElementById(
        'notifications-pref-task-complete',
      ),
      prefTaskError: document.getElementById('notifications-pref-task-error'),
      prefSystem: document.getElementById('notifications-pref-system'),
      prefPlugin: document.getElementById('notifications-pref-plugin'),
      prefSilent: document.getElementById('notifications-pref-silent'),
      prefDuration: document.getElementById('notifications-pref-duration'),
      prefSilentHoursEnabled: document.getElementById(
        'notifications-pref-silent-hours-enabled',
      ),
      prefSilentHoursStart: document.getElementById(
        'notifications-pref-silent-hours-start',
      ),
      prefSilentHoursEnd: document.getElementById(
        'notifications-pref-silent-hours-end',
      ),
      prefUnreadByDefault: document.getElementById(
        'notifications-pref-unread-by-default',
      ),
      prefSilentUnread: document.getElementById(
        'notifications-pref-silent-unread',
      ),
      prefSave: document.getElementById('notifications-pref-save'),
      prefErrorBox: document.getElementById('notifications-pref-error'),
    };
    elements.prefForm.addEventListener('submit', savePreferences);
    elements.refresh.addEventListener('click', function () {
      loadNotifications(true);
    });
    elements.readAll.addEventListener('click', function () {
      readAll(elements.readAll);
    });
    elements.clear.addEventListener('click', function () {
      clearAll(elements.clear);
    });
    elements.unreadOnly.addEventListener('change', function () {
      loadNotifications(true);
    });
    elements.category.addEventListener('change', function () {
      loadNotifications(true);
    });
    elements.silence.addEventListener('change', function () {
      loadNotifications(true);
    });
    elements.loadMore.addEventListener('click', function () {
      loadNotifications(false);
    });
    elements.body.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-action]');
      if (!button) {
        return;
      }
      runAction(button.dataset.action, button.dataset.id);
    });
  }

  global.YunaFeatures = global.YunaFeatures || {};
  global.YunaFeatures.notifications = {
    init: init,
    activate: function () {
      return Promise.all([
        loadNotifications(true),
        refreshUnread(),
        loadPreferences({ silent: true }),
      ]);
    },
    refresh: function () {
      return loadNotifications(true);
    },
    refreshUnread: refreshUnread,
  };
})(window);
