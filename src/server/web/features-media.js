(function (global) {
  'use strict';

  var ctx = null;
  var ui = null;
  var elements = null;
  var tasks = [];
  var loading = false;

  /**
   * 读取媒体状态徽标样式
   * @param status 状态
   * @returns CSS 类名
   */
  function mediaBadgeClass(status) {
    if (status === 'completed') {
      return 'badge badge--ok';
    }
    if (status === 'failed') {
      return 'badge badge--error';
    }
    if (status === 'queued' || status === 'paused') {
      return 'badge badge--warn';
    }
    return 'badge';
  }

  /**
   * 创建媒体任务条目
   * @param task 媒体任务
   * @returns 条目元素
   */
  function buildMediaItem(task) {
    var item = ui.el('article', 'record');
    var head = ui.el('div', 'record__head');
    var titleWrap = ui.el('div', 'record__title-wrap');
    titleWrap.appendChild(
      ui.el('h3', 'record__title', task.filename || task.id),
    );
    var meta = ui.el('div', 'record__meta');
    meta.appendChild(
      ui.badge(ui.mediaStatusText(task.status), mediaBadgeClass(task.status)),
    );
    meta.appendChild(ui.badge(task.kind || '媒体'));
    meta.appendChild(
      ui.el('span', 'record__meta-text', ui.formatPercent(task.progress)),
    );
    meta.appendChild(
      ui.el(
        'span',
        'record__meta-text',
        ui.formatBytes(task.downloadedBytes) +
          ' / ' +
          ui.formatBytes(task.totalBytes),
      ),
    );
    if (task.dir) {
      meta.appendChild(ui.el('span', 'record__meta-text', task.dir));
    }
    meta.appendChild(
      ui.el(
        'span',
        'record__meta-text',
        '分片 ' + task.segmentsCompleted + ' / ' + task.segmentsTotal,
      ),
    );
    titleWrap.appendChild(meta);
    head.appendChild(titleWrap);
    item.appendChild(head);

    if (task.error) {
      item.appendChild(ui.el('p', 'record__error', task.error));
    }
    if (task.outputPath) {
      item.appendChild(ui.el('p', 'notice-item__gid', task.outputPath));
    }

    var actions = ui.el('div', 'row-actions');
    if (task.status === 'queued' || task.status === 'downloading') {
      actions.appendChild(
        ui.actionButton('暂停', 'button--ghost button--sm', 'pause', '', {
          id: task.id,
        }),
      );
    }
    if (task.status === 'paused') {
      actions.appendChild(
        ui.actionButton('恢复', 'button--ghost button--sm', 'resume', '', {
          id: task.id,
        }),
      );
    }
    if (
      task.status === 'queued' ||
      task.status === 'downloading' ||
      task.status === 'paused' ||
      task.status === 'merging'
    ) {
      actions.appendChild(
        ui.actionButton('取消', 'button--danger button--sm', 'cancel', '', {
          id: task.id,
        }),
      );
    }
    if (task.status === 'failed' || task.status === 'cancelled') {
      actions.appendChild(
        ui.actionButton('重试', 'button--ghost button--sm', 'retry', '', {
          id: task.id,
        }),
      );
    }
    if (
      task.status === 'completed' ||
      task.status === 'failed' ||
      task.status === 'cancelled'
    ) {
      actions.appendChild(
        ui.actionButton('手动合并', 'button--ghost button--sm', 'merge', '', {
          id: task.id,
        }),
      );
    }
    item.appendChild(actions);
    return item;
  }

  /**
   * 渲染媒体任务列表
   */
  function renderMedia() {
    elements.list.textContent = '';
    elements.empty.hidden = tasks.length > 0;
    tasks.forEach(function (task) {
      elements.list.appendChild(buildMediaItem(task));
    });
  }

  /**
   * 加载媒体任务
   * @param options 加载选项
   */
  async function loadMedia(options) {
    var config = options || {};
    if (loading) {
      return;
    }
    loading = true;
    if (!config.silent) {
      ui.clearError(elements.listError);
    }
    try {
      var status = elements.status.value || 'all';
      var payload = await ctx.api.request(
        '/api/media?status=' + encodeURIComponent(status) + '&limit=100',
      );
      tasks = payload && Array.isArray(payload.tasks) ? payload.tasks : [];
      renderMedia();
    } catch (error) {
      if (error.status === 404) {
        ui.showError(elements.listError, '媒体接口未启用');
      } else {
        ctx.reportError(error, elements.listError, '加载媒体任务失败');
      }
    } finally {
      loading = false;
    }
  }

  /**
   * 加载 FFmpeg 状态
   */
  async function loadFfmpeg() {
    try {
      var payload = await ctx.api.request('/api/media/ffmpeg');
      var ffmpeg = payload && payload.ffmpeg ? payload.ffmpeg : null;
      elements.ffmpeg.textContent = ffmpeg
        ? ffmpeg.available
          ? 'FFmpeg 可用：' + ffmpeg.path
          : 'FFmpeg 不可用'
        : 'FFmpeg 状态未知';
    } catch (error) {
      elements.ffmpeg.textContent =
        error.status === 404 ? '媒体接口未启用' : 'FFmpeg 状态未知';
    }
  }

  /**
   * 创建媒体任务
   * @param event 表单事件
   */
  async function createMedia(event) {
    event.preventDefault();
    ui.clearError(elements.error);
    var url = elements.url.value.trim();
    if (!url) {
      ui.showError(elements.error, '请填写媒体清单地址');
      return;
    }
    var body = { url: url };
    if (elements.kind.value) {
      body.kind = elements.kind.value;
    }
    if (elements.dir.value.trim()) {
      body.dir = elements.dir.value.trim();
    }
    if (elements.filename.value.trim()) {
      body.filename = elements.filename.value.trim();
    }
    elements.submit.disabled = true;
    elements.submit.textContent = '创建中';
    try {
      await ctx.api.request('/api/media', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      elements.url.value = '';
      elements.filename.value = '';
      ctx.notify('媒体任务已创建');
      await loadMedia({ silent: true });
    } catch (error) {
      ctx.reportError(error, elements.error, '创建媒体任务失败');
    } finally {
      elements.submit.disabled = false;
      elements.submit.textContent = '创建媒体任务';
    }
  }

  /**
   * 查找当前列表中的媒体任务
   * @param id 媒体任务标识
   * @returns 媒体任务
   */
  function findMediaTask(id) {
    return (
      tasks.find(function (task) {
        return task && task.id === id;
      }) || null
    );
  }

  /**
   * 提交媒体任务操作请求
   * @param action 操作
   * @param id 媒体任务标识
   * @param trigger 触发按钮
   */
  async function requestMediaAction(action, id, trigger) {
    var idleText = trigger.textContent;
    trigger.disabled = true;
    trigger.textContent = '处理中';
    try {
      await ctx.api.request(
        '/api/media/' + encodeURIComponent(id) + '/' + action,
        { method: 'POST' },
      );
      ctx.notify('媒体任务操作完成');
      await loadMedia({ silent: true });
    } finally {
      trigger.disabled = false;
      trigger.textContent = idleText;
    }
  }

  /**
   * 执行媒体任务操作
   * @param action 操作
   * @param id 媒体任务标识
   * @param trigger 触发按钮
   */
  async function runMediaAction(action, id, trigger) {
    ui.clearError(elements.listError);
    if (action === 'cancel') {
      var task = findMediaTask(id);
      var filename = task && task.filename ? task.filename : id;
      await ctx.dialogs.confirm(
        ui.t(
          '取消媒体任务「{name}」后将停止下载并保留已下载的数据，是否继续？',
          { name: filename },
        ),
        {
          confirmLabel: '取消任务',
          loadingLabel: '取消中',
          danger: true,
          failureMessage: '媒体任务操作失败',
          run: function () {
            return requestMediaAction(action, id, trigger);
          },
        },
      );
      return;
    }
    try {
      await requestMediaAction(action, id, trigger);
    } catch (error) {
      ctx.reportError(error, elements.listError, '媒体任务操作失败');
    }
  }

  /**
   * 清理已结束媒体任务
   * @param button 触发按钮
   */
  async function cleanMedia(button) {
    ui.clearError(elements.listError);
    await ctx.dialogs.confirm(
      ui.t(
        '将清理已完成、失败和已取消的媒体任务记录，不删除输出文件，是否继续？',
      ),
      {
        confirmLabel: '清理',
        loadingLabel: '清理中',
        danger: true,
        failureMessage: '清理媒体任务失败',
        run: async function () {
          button.disabled = true;
          button.textContent = '清理中';
          try {
            var payload = await ctx.api.request('/api/media/clean', {
              method: 'POST',
            });
            ctx.notify(
              '已清理 ' + ((payload && payload.removed) || 0) + ' 个媒体任务',
            );
            await loadMedia({ silent: true });
          } finally {
            button.disabled = false;
            button.textContent = '清理已结束';
          }
        },
      },
    );
  }

  /**
   * 初始化媒体下载功能
   * @param context 应用上下文
   */
  function init(context) {
    ctx = context;
    ui = context.ui;
    elements = {
      form: document.getElementById('media-form'),
      url: document.getElementById('media-url'),
      kind: document.getElementById('media-kind'),
      dir: document.getElementById('media-dir'),
      filename: document.getElementById('media-filename'),
      submit: document.getElementById('media-submit'),
      error: document.getElementById('media-error'),
      ffmpeg: document.getElementById('media-ffmpeg'),
      status: document.getElementById('media-status-filter'),
      clean: document.getElementById('media-clean'),
      refresh: document.getElementById('media-refresh'),
      list: document.getElementById('media-list'),
      empty: document.getElementById('media-empty'),
      listError: document.getElementById('media-list-error'),
    };
    elements.form.addEventListener('submit', createMedia);
    elements.status.addEventListener('change', function () {
      loadMedia();
    });
    elements.refresh.addEventListener('click', function () {
      loadMedia();
    });
    elements.clean.addEventListener('click', function () {
      cleanMedia(elements.clean);
    });
    elements.list.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-action]');
      if (!button) {
        return;
      }
      if (button.dataset.action === 'merge') {
        var task = findMediaTask(button.dataset.id);
        if (task && global.YunaMediaMerge) {
          global.YunaMediaMerge.open(
            ctx,
            task,
            button,
            elements.listError,
            function () {
              void loadMedia({ silent: true });
            },
          );
        }
        return;
      }
      runMediaAction(button.dataset.action, button.dataset.id, button);
    });
  }

  global.YunaFeatures = global.YunaFeatures || {};
  global.YunaFeatures.media = {
    init: init,
    activate: function () {
      return Promise.all([loadMedia(), loadFfmpeg()]);
    },
    refresh: function () {
      return loadMedia({ silent: true });
    },
  };
})(window);
