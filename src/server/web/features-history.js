(function (global) {
  'use strict';

  var ctx = null;
  var ui = null;
  var elements = null;
  var items = [];
  var total = 0;
  var loading = false;

  /**
   * 创建历史记录条目
   * @param task 任务
   * @returns 条目元素
   */
  function buildHistoryItem(task) {
    var item = ui.el('article', 'record');
    var head = ui.el('div', 'record__head');
    var titleWrap = ui.el('div', 'record__title-wrap');
    titleWrap.appendChild(ui.el('h3', 'record__title', task.name || task.gid));
    var meta = ui.el('div', 'record__meta');
    meta.appendChild(
      ui.badge(ui.historyStatusText(task.status), ui.statusBadgeClass(task.status)),
    );
    meta.appendChild(
      ui.el(
        'span',
        'record__meta-text',
        task.totalLength > 0
          ? ui.formatBytes(task.completedLength) +
            ' / ' +
            ui.formatBytes(task.totalLength)
          : '大小未知',
      ),
    );
    if (task.dir) {
      meta.appendChild(ui.el('span', 'record__meta-text', task.dir));
    }
    if (task.infoHash) {
      meta.appendChild(ui.el('span', 'record__meta-text', 'infoHash ' + task.infoHash));
    }
    titleWrap.appendChild(meta);
    head.appendChild(titleWrap);
    item.appendChild(head);

    if (task.errorMessage) {
      item.appendChild(ui.el('p', 'record__error', task.errorMessage));
    }

    var actions = ui.el('div', 'row-actions');
    if (task.status === 'error' || task.status === 'removed') {
      actions.appendChild(
        ui.actionButton('重试', 'button--ghost button--sm', 'readd', task.gid, {
          mode: 'retry',
        }),
      );
    }
    if (task.status === 'complete' || task.status === 'error') {
      actions.appendChild(
        ui.actionButton(
          '重新下载',
          'button--ghost button--sm',
          'readd',
          task.gid,
          { mode: 'redownload' },
        ),
      );
    }
    actions.appendChild(
      ui.actionButton(
        '删除文件',
        'button--danger button--sm',
        'delete-files',
        task.gid,
      ),
    );
    item.appendChild(actions);
    return item;
  }

  /**
   * 渲染历史记录列表
   */
  function renderHistory() {
    elements.body.textContent = '';
    elements.empty.hidden = items.length > 0;
    items.forEach(function (task) {
      elements.body.appendChild(buildHistoryItem(task));
    });
    elements.count.textContent =
      '显示 ' + items.length + ' / 共 ' + total + ' 条';
    elements.loadMore.hidden = items.length >= total;
    elements.loadMore.disabled = loading;
    elements.refresh.disabled = loading;
  }

  /**
   * 加载历史记录
   * @param reset 是否重置分页
   */
  async function loadHistory(reset) {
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
    var status = elements.status.value;
    var limit = Number(elements.limit.value) || 20;
    var offset = reset ? 0 : items.length;
    elements.loadMore.disabled = true;
    elements.refresh.disabled = true;
    try {
      var payload = await ctx.api.request(
        '/api/history?status=' +
          encodeURIComponent(status) +
          '&offset=' +
          offset +
          '&limit=' +
          limit,
      );
      var page = payload && Array.isArray(payload.tasks) ? payload.tasks : [];
      items = items.concat(page);
      total = payload && typeof payload.total === 'number' ? payload.total : items.length;
      renderHistory();
      if (payload && payload.degraded) {
        ui.showError(elements.error, '历史存储已降级，当前展示可能不完整');
      }
    } catch (error) {
      ctx.reportError(error, elements.error, '加载历史记录失败');
      elements.empty.hidden = items.length > 0;
    } finally {
      loading = false;
      elements.loadMore.disabled = false;
      elements.refresh.disabled = false;
      renderHistory();
    }
  }

  /**
   * 提交历史记录操作请求
   * @param action 操作
   * @param gid 任务 GID
   * @param trigger 触发按钮
   */
  async function performHistoryAction(action, gid, trigger) {
    if (action === 'readd') {
      var result = await ctx.api.request('/api/tasks/batch/re-add', {
        method: 'POST',
        body: JSON.stringify({
          gids: [gid],
          mode: (trigger && trigger.dataset.mode) || 'retry',
          overwrite: false,
        }),
      });
      if (result && result.failedCount > 0) {
        var failure = (result.results || []).find(function (item) {
          return item && item.success === false;
        });
        ui.showError(
          elements.error,
          (failure && failure.error) || '重新添加任务失败',
        );
      } else {
        ctx.notify('已重新添加任务');
      }
      ctx.refreshTasks();
      return;
    }
    if (action === 'delete-files') {
      var deleteResult = await ctx.api.request(
        '/api/tasks/batch/delete-files',
        {
          method: 'POST',
          body: JSON.stringify({ gids: [gid], deleteFiles: true }),
        },
      );
      if (deleteResult && deleteResult.failedCount > 0) {
        var deleteFailure = (deleteResult.results || []).find(function (item) {
          return item && item.success === false;
        });
        ui.showError(
          elements.error,
          (deleteFailure && deleteFailure.error) || '删除文件失败',
        );
      } else {
        ctx.notify('历史任务与文件已删除');
      }
      await loadHistory(true);
    }
  }

  /**
   * 执行历史记录操作
   * @param action 操作
   * @param gid 任务 GID
   * @param trigger 触发按钮
   */
  async function runAction(action, gid, trigger) {
    ui.clearError(elements.error);
    if (action === 'delete-files') {
      await ctx.dialogs.confirm(
        '将永久删除该历史任务及本地文件，且无法撤销。',
        {
          confirmLabel: '删除任务与文件',
          loadingLabel: '删除中',
          danger: true,
          failureMessage: '历史任务操作失败',
          run: function () {
            return performHistoryAction(action, gid, trigger);
          },
        },
      );
      return;
    }
    var idleText = trigger.textContent;
    trigger.disabled = true;
    trigger.textContent = '处理中';
    try {
      await performHistoryAction(action, gid, trigger);
    } catch (error) {
      ctx.reportError(error, elements.error, '历史任务操作失败');
    } finally {
      trigger.disabled = false;
      trigger.textContent = idleText;
    }
  }

  /**
   * 初始化历史记录功能
   * @param context 应用上下文
   */
  function init(context) {
    ctx = context;
    ui = context.ui;
    elements = {
      status: document.getElementById('history-status'),
      limit: document.getElementById('history-limit'),
      refresh: document.getElementById('history-refresh'),
      loadMore: document.getElementById('history-load-more'),
      count: document.getElementById('history-count'),
      body: document.getElementById('history-body'),
      empty: document.getElementById('history-empty'),
      error: document.getElementById('history-error'),
    };
    elements.status.addEventListener('change', function () {
      loadHistory(true);
    });
    elements.limit.addEventListener('change', function () {
      loadHistory(true);
    });
    elements.refresh.addEventListener('click', function () {
      loadHistory(true);
    });
    elements.loadMore.addEventListener('click', function () {
      loadHistory(false);
    });
    elements.body.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-action]');
      if (!button) {
        return;
      }
      runAction(button.dataset.action, button.dataset.gid, button);
    });
  }

  global.YunaFeatures = global.YunaFeatures || {};
  global.YunaFeatures.history = {
    init: init,
    activate: function () {
      return loadHistory(true);
    },
    refresh: function () {
      return loadHistory(true);
    },
  };
})(window);
