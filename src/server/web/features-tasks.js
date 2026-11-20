(function (global) {
  'use strict';

  var ctx = null;
  var ui = null;
  var elements = null;
  var selected = new Set();
  var tasks = [];
  /** 当前分页偏移 */
  var pageOffset = 0;
  /** 当前每页条数 */
  var pageLimit = 50;
  /** 当前查询总数 */
  var totalTasks = 0;
  /** 最近一次渲染签名 */
  var renderSignature = '';
  /** 任务事件流控制器 */
  var streamController = null;
  /** 任务事件流是否已连接 */
  var streamConnected = false;
  /** 最近一次统计刷新时间 */
  var statsRefreshAt = 0;

  /**
   * 设置按钮忙碌状态
   * @param button 按钮
   * @param busy 是否忙碌
   * @param busyText 忙碌文本
   */
  function setButtonBusy(button, busy, busyText) {
    if (!button) {
      return;
    }
    if (busy) {
      button.dataset.idleText = button.textContent;
      button.disabled = true;
      button.setAttribute('aria-busy', 'true');
      button.textContent = busyText || '处理中';
      return;
    }
    button.disabled = false;
    button.removeAttribute('aria-busy');
    if (button.dataset.idleText) {
      button.textContent = button.dataset.idleText;
      delete button.dataset.idleText;
    }
  }

  /**
   * 设置任务表格忙碌状态
   * @param busy 是否忙碌
   */
  function setTableBusy(busy) {
    if (!elements.table) {
      return;
    }
    elements.table.setAttribute('aria-busy', busy ? 'true' : 'false');
  }

  /**
   * 构建任务查询路径
   * @returns 查询路径
   */
  function buildTasksQuery() {
    return (
      '/api/tasks?status=' +
      encodeURIComponent(elements.taskFilter.value) +
      '&offset=' +
      pageOffset +
      '&limit=' +
      pageLimit
    );
  }

  /**
   * 构建任务事件流路径
   * @returns 事件流路径
   */
  function buildTasksStreamPath() {
    return (
      '/api/tasks/events?status=' +
      encodeURIComponent(elements.taskFilter.value) +
      '&offset=' +
      pageOffset +
      '&limit=' +
      pageLimit
    );
  }

  /**
   * 读取分页总数
   * @param payload 接口返回
   * @param list 任务列表
   * @returns 总数
   */
  function readTotal(payload, list) {
    if (payload && typeof payload.total === 'number' && payload.total >= 0) {
      return payload.total;
    }
    return pageOffset + list.length;
  }

  /**
   * 判断事件是否匹配当前查询
   * @param query 事件查询
   * @returns 是否匹配
   */
  function matchesTaskQuery(query) {
    if (!query) {
      return false;
    }
    return (
      query.status === elements.taskFilter.value &&
      Number(query.offset) === pageOffset &&
      Number(query.limit) === pageLimit
    );
  }

  /**
   * 更新分页显示
   */
  function updatePagination() {
    var pages = Math.max(1, Math.ceil(totalTasks / pageLimit));
    var current = Math.min(pages, Math.floor(pageOffset / pageLimit) + 1);
    elements.pageInfo.textContent =
      '第 ' + current + ' / ' + pages + ' 页 · 共 ' + totalTasks + ' 条';
    elements.tasksPrev.disabled = pageOffset <= 0;
    elements.tasksNext.disabled = pageOffset + pageLimit >= totalTasks;
  }

  /**
   * 清理不可见的选中任务
   * @param list 当前页任务
   */
  function pruneSelection(list) {
    var visible = new Set(
      list.map(function (task) {
        return task.gid;
      }),
    );
    Array.from(selected).forEach(function (gid) {
      if (!visible.has(gid)) {
        selected.delete(gid);
      }
    });
  }

  /**
   * 应用任务分页数据
   * @param payload 接口或事件返回
   * @returns 是否发生渲染
   */
  function applyTaskPayload(payload) {
    var list = payload && Array.isArray(payload.tasks) ? payload.tasks : [];
    var total = readTotal(payload, list);
    var signature = JSON.stringify({
      status: elements.taskFilter.value,
      offset: pageOffset,
      limit: pageLimit,
      total: total,
      tasks: list,
    });
    if (signature === renderSignature) {
      return false;
    }
    renderSignature = signature;
    tasks = list;
    totalTasks = total;
    pruneSelection(tasks);
    ui.renderTasks(elements, tasks, selected);
    updateSelectionView();
    updatePagination();
    return true;
  }

  /**
   * 处理任务事件帧
   * @param frame 事件帧
   */
  function handleTaskEventFrame(frame) {
    if (!frame || frame.indexOf('data:') < 0) {
      return;
    }
    var eventName = 'message';
    var dataLines = [];
    frame.split('\n').forEach(function (line) {
      if (line.indexOf('event:') === 0) {
        eventName = line.slice(6).trim();
        return;
      }
      if (line.indexOf('data:') === 0) {
        dataLines.push(line.slice(5).trimStart());
      }
    });
    if (eventName !== 'tasks' || dataLines.length === 0) {
      return;
    }
    var payload = null;
    try {
      payload = JSON.parse(dataLines.join('\n'));
    } catch (_error) {
      return;
    }
    if (!matchesTaskQuery(payload.query)) {
      return;
    }
    if (applyTaskPayload(payload)) {
      var now = Date.now();
      if (now - statsRefreshAt >= 4000) {
        statsRefreshAt = now;
        ctx.refreshStats();
      }
    }
  }

  /**
   * 读取任务事件流
   * @param controller 中断控制器
   * @param headers 请求头
   * @param path 事件流路径
   */
  async function readTaskStream(controller, headers, path) {
    try {
      var requestPath =
        window.YunaApi && window.YunaApi.withBase
          ? window.YunaApi.withBase(path)
          : path;
      var response = await window.fetch(requestPath, {
        method: 'GET',
        headers: headers,
        cache: 'no-store',
        credentials: 'same-origin',
        signal: controller ? controller.signal : undefined,
      });
      if (
        !response ||
        !response.ok ||
        !response.body ||
        typeof response.body.getReader !== 'function'
      ) {
        return;
      }
      if (streamController !== controller) {
        return;
      }
      streamConnected = true;
      var reader = response.body.getReader();
      var decoder = new window.TextDecoder();
      var buffer = '';
      var chunk = await reader.read();
      while (!chunk.done) {
        buffer += decoder.decode(chunk.value, { stream: true });
        var separator = buffer.indexOf('\n\n');
        while (separator >= 0) {
          handleTaskEventFrame(buffer.slice(0, separator));
          buffer = buffer.slice(separator + 2);
          separator = buffer.indexOf('\n\n');
        }
        chunk = await reader.read();
      }
    } catch (_error) {
      // 中断或网络异常时回退到轮询
    } finally {
      if (streamController === controller) {
        streamController = null;
        streamConnected = false;
      }
    }
  }

  /**
   * 停止任务事件流
   */
  function stopTaskStream() {
    var controller = streamController;
    streamController = null;
    streamConnected = false;
    if (controller) {
      try {
        controller.abort();
      } catch (_error) {
        return;
      }
    }
  }

  /**
   * 启动任务事件流
   */
  function startTaskStream() {
    if (
      typeof window.fetch !== 'function' ||
      typeof window.TextDecoder !== 'function' ||
      typeof window.AbortController !== 'function'
    ) {
      return;
    }
    stopTaskStream();
    var controller = new window.AbortController();
    streamController = controller;
    void readTaskStream(controller, {}, buildTasksStreamPath());
  }

  /**
   * 读取选中任务列表
   * @returns 任务 GID 列表
   */
  function selectedGids() {
    return Array.from(selected);
  }

  /**
   * 更新选择状态显示
   */
  function updateSelectionView() {
    var visibleGids = tasks.map(function (task) {
      return task.gid;
    });
    var selectedVisible = visibleGids.filter(function (gid) {
      return selected.has(gid);
    });
    elements.selectedCount.textContent =
      selectedVisible.length > 0
        ? '已选择 ' + selectedVisible.length + ' 个任务'
        : '未选择任务';
    elements.selectAll.checked =
      visibleGids.length > 0 && selectedVisible.length === visibleGids.length;
    elements.selectAll.indeterminate =
      selectedVisible.length > 0 && selectedVisible.length < visibleGids.length;
  }

  /**
   * 读取批处理结果摘要
   * @param result 接口返回
   * @returns 摘要文本
   */
  function summarizeResult(result) {
    if (!result) {
      return '操作完成';
    }
    if (Array.isArray(result.moved)) {
      return (
        '已移动 ' +
        result.moved.length +
        ' 个，未变化 ' +
        (result.unchanged || []).length +
        ' 个，失败 ' +
        (result.failed || []).length +
        ' 个'
      );
    }
    if (typeof result.successCount === 'number') {
      return (
        '成功 ' +
        result.successCount +
        ' / 共 ' +
        result.totalCount +
        ' 个，失败 ' +
        result.failedCount +
        ' 个'
      );
    }
    return '操作完成';
  }

  /**
   * 展示批处理中的失败信息
   * @param result 接口返回
   * @param errorNode 错误容器
   */
  function reportBatchFailures(result, errorNode) {
    if (!result) {
      return;
    }
    var failure = null;
    if (Array.isArray(result.failed) && result.failed.length > 0) {
      failure = result.failed[0];
    }
    if (Array.isArray(result.results)) {
      failure = result.results.find(function (item) {
        return item && item.success === false;
      });
    }
    if (failure) {
      var reasonText = failure.reason
        ? ui.conflictReasonText(failure.reason)
        : '部分任务操作失败';
      ui.showError(errorNode, failure.error || reasonText);
    }
  }

  /**
   * 加载任务列表
   * @param options 加载选项
   */
  async function loadTasks(options) {
    var config = options || {};
    if (!config.silent) {
      ui.clearError(elements.tasksError);
    }
    setTableBusy(true);
    try {
      var payload = await ctx.api.request(buildTasksQuery());
      var list = payload && Array.isArray(payload.tasks) ? payload.tasks : [];
      var total = readTotal(payload, list);
      if (pageOffset > 0 && list.length === 0 && total > 0 && !config.clamped) {
        pageOffset = Math.max(
          0,
          (Math.ceil(total / pageLimit) - 1) * pageLimit,
        );
        await loadTasks({ silent: true, clamped: true });
        return;
      }
      applyTaskPayload(payload);
    } catch (error) {
      tasks = [];
      totalTasks = 0;
      renderSignature = '';
      elements.tbody.textContent = '';
      elements.empty.hidden = false;
      elements.table.hidden = true;
      updatePagination();
      ctx.reportError(error, elements.tasksError, '加载任务失败');
    } finally {
      setTableBusy(false);
    }
  }

  /**
   * 打开任务文件选择弹窗
   * @param gid 任务 GID
   * @param trigger 触发按钮
   */
  async function openFileSelection(gid, trigger) {
    setButtonBusy(trigger, true, '读取中');
    try {
      var payload = await ctx.api.request(
        '/api/tasks/' + encodeURIComponent(gid),
      );
      var task = payload && payload.task ? payload.task : null;
      if (!task) {
        throw new Error('任务不存在');
      }
      var body = ui.el('div', 'file-select');
      var errorNode = ui.el('div', 'alert');
      errorNode.hidden = true;
      body.appendChild(errorNode);
      var files = Array.isArray(task.files) ? task.files : [];
      if (!task.isBt) {
        body.appendChild(ui.el('p', 'hint', '该任务不是 BT 任务，无需选择文件'));
      } else if (files.length === 0) {
        body.appendChild(
          ui.el(
            'p',
            'hint',
            task.metadataReady === false
              ? 'BT 元数据尚未就绪，请稍后重试'
              : '该任务没有可选择的文件',
          ),
        );
      } else {
        body.appendChild(
          ui.el(
            'p',
            'hint',
            '勾选需要下载的文件（aria2 文件序号从 1 开始）',
          ),
        );
        var list = ui.el('div', 'file-select__list');
        files.forEach(function (file) {
          var label = ui.el('label', 'file-select__item');
          var checkbox = document.createElement('input');
          checkbox.type = 'checkbox';
          checkbox.className = 'row-checkbox';
          checkbox.value = String(file.index);
          checkbox.checked = Boolean(file.selected);
          var name = String(file.path || '').split(/[\\/]/).pop() || file.path;
          var info = ui.el('div', 'file-select__info');
          info.appendChild(ui.el('span', 'file-select__name', name));
          info.appendChild(
            ui.el(
              'span',
              'file-select__meta',
              '序号 ' +
                file.index +
                ' · ' +
                ui.formatBytes(file.length) +
                ' · 已完成 ' +
                ui.formatBytes(file.completedLength),
            ),
          );
          label.appendChild(checkbox);
          label.appendChild(info);
          list.appendChild(label);
        });
        body.appendChild(list);
      }
      ctx.dialogs.open({
        title: '选择 BT 文件',
        body: body,
        actions: [
          {
            label: '取消',
            className: 'button--ghost',
            onClick: ctx.dialogs.close,
          },
          {
            label: '保存选择',
            className: '',
            onClick: async function () {
              if (!task.isBt || files.length === 0) {
                ctx.dialogs.close();
                return;
              }
              var indexes = Array.from(
                body.querySelectorAll('.file-select__list input:checked'),
              ).map(function (input) {
                return Number(input.value);
              });
              if (indexes.length === 0) {
                ui.showError(errorNode, '请至少选择一个文件');
                return;
              }
              try {
                await ctx.api.request(
                  '/api/tasks/' +
                    encodeURIComponent(gid) +
                    '/select-files',
                  {
                    method: 'POST',
                    body: JSON.stringify({ indexes: indexes }),
                  },
                );
                ctx.dialogs.close();
                ctx.notify('文件选择已更新');
                await loadTasks({ silent: true });
              } catch (error) {
                ctx.reportError(error, errorNode, '提交文件选择失败');
              }
            },
          },
        ],
      });
    } catch (error) {
      ctx.reportError(error, elements.tasksError, '读取任务详情失败');
    } finally {
      setButtonBusy(trigger, false);
    }
  }

  /**
   * 提交单任务操作请求
   * @param action 操作
   * @param gid 任务 GID
   * @param trigger 触发按钮
   */
  async function performTaskAction(action, gid, trigger) {
    if (action === 'pause' || action === 'resume') {
      await ctx.api.request(
        '/api/tasks/' + encodeURIComponent(gid) + '/' + action,
        { method: 'POST' },
      );
      ctx.notify(action === 'pause' ? '任务已暂停' : '任务已恢复');
    } else if (action === 'remove') {
      await ctx.api.request('/api/tasks/' + encodeURIComponent(gid), {
        method: 'DELETE',
      });
      ctx.notify('任务记录已移除');
      selected.delete(gid);
    } else if (action === 'readd') {
      var result = await ctx.api.request('/api/tasks/batch/re-add', {
        method: 'POST',
        body: JSON.stringify({
          gids: [gid],
          mode: (trigger && trigger.dataset.mode) || 'retry',
          overwrite: false,
        }),
      });
      ctx.notify(summarizeResult(result));
      reportBatchFailures(result, elements.tasksError);
    } else if (action === 'delete-files') {
      var deleteResult = await ctx.api.request(
        '/api/tasks/batch/delete-files',
        {
          method: 'POST',
          body: JSON.stringify({ gids: [gid], deleteFiles: true }),
        },
      );
      ctx.notify(summarizeResult(deleteResult));
      reportBatchFailures(deleteResult, elements.tasksError);
      selected.delete(gid);
    }
    await loadTasks({ silent: true });
    ctx.refreshStats();
  }

  /**
   * 执行单任务操作
   * @param action 操作
   * @param gid 任务 GID
   * @param trigger 触发按钮
   */
  async function runTaskAction(action, gid, trigger) {
    ui.clearError(elements.tasksError);
    if (action === 'inspector') {
      setButtonBusy(trigger, true, '读取中');
      try {
        await global.YunaTaskInspector.open(ctx, gid);
      } finally {
        setButtonBusy(trigger, false);
      }
      return;
    }
    if (action === 'select-files') {
      await openFileSelection(gid, trigger);
      return;
    }
    if (action === 'delete-files' || action === 'remove') {
      var deletingFiles = action === 'delete-files';
      await ctx.dialogs.confirm(
        deletingFiles
          ? '将永久删除该任务及本地文件，且无法撤销。'
          : '仅移除任务记录，保留本地文件。',
        {
          confirmLabel: deletingFiles ? '删除任务与文件' : '移除记录',
          loadingLabel: deletingFiles ? '删除中' : '移除中',
          danger: deletingFiles,
          failureMessage: '任务操作失败',
          run: function () {
            return performTaskAction(action, gid, trigger);
          },
        },
      );
      return;
    }
    setButtonBusy(trigger, true);
    try {
      await performTaskAction(action, gid, trigger);
    } catch (error) {
      ctx.reportError(error, elements.tasksError, '任务操作失败');
    } finally {
      setButtonBusy(trigger, false);
    }
  }

  /**
   * 提交批量操作请求
   * @param gids 任务 GID 列表
   * @param path 接口路径
   * @param body 请求体
   * @param config 额外选项
   */
  async function performBatch(gids, path, body, config) {
    var payload = Object.assign({ gids: gids }, body || {});
    var result = await ctx.api.request(path, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    ctx.notify(summarizeResult(result));
    reportBatchFailures(result, elements.tasksError);
    if (config.clearSelection) {
      selected.clear();
    }
    await loadTasks({ silent: true });
    updateSelectionView();
    ctx.refreshStats();
  }

  /**
   * 执行批量操作
   * @param button 触发按钮
   * @param path 接口路径
   * @param body 请求体
   * @param options 额外选项
   */
  async function runBatch(button, path, body, options) {
    var config = options || {};
    ui.clearError(elements.tasksError);
    var gids = selectedGids();
    if (gids.length === 0) {
      ui.showError(elements.tasksError, '请先选择任务');
      return;
    }
    var confirmMessage =
      typeof config.confirmMessage === 'function'
        ? config.confirmMessage(gids)
        : config.confirmMessage;
    if (confirmMessage) {
      await ctx.dialogs.confirm(confirmMessage, {
        confirmLabel: config.confirmLabel || '确认',
        loadingLabel: config.loadingLabel || '处理中',
        danger: Boolean(config.danger),
        failureMessage: '批量操作失败',
        run: function () {
          return performBatch(gids, path, body, config);
        },
      });
      return;
    }
    setButtonBusy(button, true);
    try {
      await performBatch(gids, path, body, config);
    } catch (error) {
      ctx.reportError(error, elements.tasksError, '批量操作失败');
    } finally {
      setButtonBusy(button, false);
    }
  }

  /**
   * 提交添加任务表单
   * @param event 表单事件
   */
  async function addTask(event) {
    event.preventDefault();
    ui.clearError(elements.addError);
    var dir = elements.dir.value.trim();
    var out = elements.out.value.trim();
    var duplicatePolicy = elements.duplicatePolicy.value;
    var torrentFile = elements.torrentFile.files[0] || null;
    var metalinkFile = elements.metalinkFile.files[0] || null;

    if (torrentFile && metalinkFile) {
      ui.showError(elements.addError, '种子与 Metalink 不能同时选择');
      return;
    }

    var uris = elements.uris.value
      .split('\n')
      .map(function (line) {
        return line.trim();
      })
      .filter(function (line) {
        return line.length > 0;
      });

    if (!torrentFile && !metalinkFile && uris.length === 0) {
      ui.showError(elements.addError, '请至少填写一个下载地址或选择种子文件');
      return;
    }

    setButtonBusy(elements.addSubmit, true, '添加中');
    try {
      var body = {};
      if (dir) {
        body.dir = dir;
      }
      if (torrentFile) {
        body.torrent = await ui.readFileBase64(torrentFile);
        if (duplicatePolicy) {
          body.duplicatePolicy = duplicatePolicy;
        }
      } else if (metalinkFile) {
        body.metalink = await ui.readFileBase64(metalinkFile);
      } else {
        body.uris = uris;
        if (out) {
          body.out = out;
        }
        if (duplicatePolicy) {
          body.duplicatePolicy = duplicatePolicy;
        }
      }
      var result = await ctx.api.request('/api/tasks', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      elements.uris.value = '';
      elements.out.value = '';
      elements.torrentFile.value = '';
      elements.metalinkFile.value = '';
      elements.torrentFileName.textContent = '未选择文件';
      elements.metalinkFileName.textContent = '未选择文件';
      ctx.notify(
        '已添加 ' + (result && result.count ? result.count : uris.length) + ' 个任务',
      );
      await loadTasks({ silent: true });
      ctx.refreshStats();
    } catch (error) {
      ctx.reportError(error, elements.addError, '添加任务失败');
    } finally {
      setButtonBusy(elements.addSubmit, false);
    }
  }

  /**
   * 初始化下载任务功能
   * @param context 应用上下文
   */
  function init(context) {
    ctx = context;
    ui = context.ui;
    elements = {
      addForm: document.getElementById('add-form'),
      uris: document.getElementById('uris'),
      dir: document.getElementById('dir'),
      dirBrowse: document.getElementById('dir-browse'),
      out: document.getElementById('out'),
      duplicatePolicy: document.getElementById('duplicate-policy'),
      torrentFile: document.getElementById('torrent-file'),
      metalinkFile: document.getElementById('metalink-file'),
      torrentFileName: document.getElementById('torrent-file-name'),
      metalinkFileName: document.getElementById('metalink-file-name'),
      addSubmit: document.getElementById('add-submit'),
      addError: document.getElementById('add-error'),
      taskFilter: document.getElementById('task-filter'),
      tasksRefresh: document.getElementById('tasks-refresh'),
      taskPageSize: document.getElementById('task-page-size'),
      tasksPrev: document.getElementById('tasks-prev'),
      tasksNext: document.getElementById('tasks-next'),
      pageInfo: document.getElementById('tasks-page-info'),
      tasksTable: document.getElementById('tasks-table'),
      tasksBody: document.getElementById('tasks-body'),
      tasksEmpty: document.getElementById('tasks-empty'),
      table: document.getElementById('tasks-table'),
      tbody: document.getElementById('tasks-body'),
      empty: document.getElementById('tasks-empty'),
      tasksError: document.getElementById('tasks-error'),
      selectAll: document.getElementById('task-select-all'),
      selectedCount: document.getElementById('task-selected-count'),
      statStopped: document.getElementById('stat-stopped'),
      pauseAll: document.getElementById('pause-all'),
      resumeAll: document.getElementById('resume-all'),
      clearStopped: document.getElementById('clear-stopped'),
      batchPause: document.getElementById('batch-pause'),
      batchResume: document.getElementById('batch-resume'),
      batchRemove: document.getElementById('batch-remove'),
      batchStopSeeding: document.getElementById('batch-stop-seeding'),
      batchDeleteFiles: document.getElementById('batch-delete-files'),
      batchMoveDirection: document.getElementById('batch-move-direction'),
      batchMove: document.getElementById('batch-move'),
      readdMode: document.getElementById('readd-mode'),
      batchReadd: document.getElementById('batch-readd'),
      batchClearSelection: document.getElementById('batch-clear-selection'),
    };

    elements.addForm.addEventListener('submit', addTask);
    elements.dirBrowse.addEventListener('click', function () {
      ctx.dialogs.openDirectoryPicker(ctx, {
        initialPath: elements.dir.value.trim(),
        title: '选择下载目录',
        onSelect: function (path) {
          elements.dir.value = path;
        },
      });
    });
    elements.torrentFile.addEventListener('change', function () {
      var file = elements.torrentFile.files[0] || null;
      elements.torrentFileName.textContent = file ? file.name : '未选择文件';
      if (file) {
        elements.metalinkFile.value = '';
        elements.metalinkFileName.textContent = '未选择文件';
      }
    });
    elements.metalinkFile.addEventListener('change', function () {
      var file = elements.metalinkFile.files[0] || null;
      elements.metalinkFileName.textContent = file ? file.name : '未选择文件';
      if (file) {
        elements.torrentFile.value = '';
        elements.torrentFileName.textContent = '未选择文件';
      }
    });
    elements.taskFilter.addEventListener('change', function () {
      pageOffset = 0;
      loadTasks();
      startTaskStream();
    });
    elements.taskPageSize.addEventListener('change', function () {
      var nextLimit = Number(elements.taskPageSize.value);
      pageLimit = nextLimit > 0 ? nextLimit : 50;
      pageOffset = 0;
      loadTasks();
      startTaskStream();
    });
    elements.tasksPrev.addEventListener('click', function () {
      if (pageOffset <= 0) {
        return;
      }
      pageOffset = Math.max(0, pageOffset - pageLimit);
      loadTasks();
      startTaskStream();
    });
    elements.tasksNext.addEventListener('click', function () {
      if (pageOffset + pageLimit >= totalTasks) {
        return;
      }
      pageOffset += pageLimit;
      loadTasks();
      startTaskStream();
    });
    elements.tasksRefresh.addEventListener('click', function () {
      loadTasks();
    });
    elements.selectAll.addEventListener('change', function () {
      if (elements.selectAll.checked) {
        tasks.forEach(function (task) {
          selected.add(task.gid);
        });
      } else {
        selected.clear();
      }
      ui.renderTasks(elements, tasks, selected);
      updateSelectionView();
    });
    elements.tasksBody.addEventListener('change', function (event) {
      var target = event.target;
      if (!target || !target.dataset || !target.dataset.selectGid) {
        return;
      }
      if (target.checked) {
        selected.add(target.dataset.selectGid);
      } else {
        selected.delete(target.dataset.selectGid);
      }
      updateSelectionView();
    });
    elements.tasksBody.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-action]');
      if (!button) {
        return;
      }
      runTaskAction(button.dataset.action, button.dataset.gid, button);
    });
    elements.pauseAll.addEventListener('click', function () {
      runGlobalAction(elements.pauseAll, '/api/tasks/pause-all', '已暂停全部任务');
    });
    elements.resumeAll.addEventListener('click', function () {
      runGlobalAction(elements.resumeAll, '/api/tasks/resume-all', '已恢复全部任务');
    });
    elements.clearStopped.addEventListener('click', function () {
      confirmGlobalAction(
        '/api/tasks/clear-stopped',
        buildClearStoppedMessage(),
        '已清理已停止任务',
      );
    });
    elements.batchPause.addEventListener('click', function () {
      runBatch(elements.batchPause, '/api/tasks/batch/pause', {});
    });
    elements.batchResume.addEventListener('click', function () {
      runBatch(elements.batchResume, '/api/tasks/batch/resume', {});
    });
    elements.batchRemove.addEventListener('click', function () {
      runBatch(elements.batchRemove, '/api/tasks/batch/remove', {}, {
        confirmMessage: function (gids) {
          return ui.t(
            '将移除所选 {count} 个任务的记录，本地已下载文件会保留，是否继续？',
            { count: gids.length },
          );
        },
        confirmLabel: '移除记录',
        clearSelection: true,
      });
    });
    elements.batchStopSeeding.addEventListener('click', function () {
      runBatch(elements.batchStopSeeding, '/api/tasks/batch/stop-seeding', {}, {
        confirmMessage: function (gids) {
          return ui.t(
            '将停止所选 {count} 个任务的做种，任务记录与本地文件会保留，是否继续？',
            { count: gids.length },
          );
        },
        confirmLabel: '停止做种',
      });
    });
    elements.batchDeleteFiles.addEventListener('click', function () {
      runBatch(
        elements.batchDeleteFiles,
        '/api/tasks/batch/delete-files',
        { deleteFiles: true },
        {
          confirmMessage: function (gids) {
            return ui.t(
              '将永久删除所选 {count} 个任务及本地文件，且无法撤销。',
              { count: gids.length },
            );
          },
          confirmLabel: '删除任务与文件',
          danger: true,
          clearSelection: true,
        },
      );
    });
    elements.batchMove.addEventListener('click', function () {
      runBatch(elements.batchMove, '/api/tasks/batch/move', {
        direction: elements.batchMoveDirection.value,
      });
    });
    elements.batchReadd.addEventListener('click', function () {
      runBatch(elements.batchReadd, '/api/tasks/batch/re-add', {
        mode: elements.readdMode.value,
        overwrite: false,
      });
    });
    elements.batchClearSelection.addEventListener('click', function () {
      selected.clear();
      ui.renderTasks(elements, tasks, selected);
      updateSelectionView();
    });
    window.addEventListener('beforeunload', stopTaskStream);
  }

  /**
   * 提交全局任务操作请求
   * @param path 接口路径
   * @param message 成功提示
   */
  async function performGlobalAction(path, message) {
    await ctx.api.request(path, { method: 'POST' });
    ctx.notify(message);
    await loadTasks({ silent: true });
    ctx.refreshStats();
  }

  /**
   * 执行全局任务操作
   * @param button 触发按钮
   * @param path 接口路径
   * @param message 成功提示
   */
  async function runGlobalAction(button, path, message) {
    ui.clearError(elements.tasksError);
    setButtonBusy(button, true);
    try {
      await performGlobalAction(path, message);
    } catch (error) {
      ctx.reportError(error, elements.tasksError, '任务操作失败');
    } finally {
      setButtonBusy(button, false);
    }
  }

  /**
   * 构建清理已停止任务的确认文本
   * @returns 确认文本
   */
  function buildClearStoppedMessage() {
    var stoppedText = elements.statStopped
      ? elements.statStopped.textContent
      : '';
    var count = parseInt(stoppedText, 10);
    if (count > 0) {
      return ui.t(
        '将清理已停止的 {count} 个任务记录，本地已下载文件会保留，是否继续？',
        { count: count },
      );
    }
    return ui.t('将清理全部已停止任务记录，本地已下载文件会保留，是否继续？');
  }

  /**
   * 执行带确认的全局任务操作
   * @param path 接口路径
   * @param message 确认文本
   * @param successMessage 成功提示
   */
  async function confirmGlobalAction(path, message, successMessage) {
    await ctx.dialogs.confirm(message, {
      confirmLabel: '清理',
      loadingLabel: '清理中',
      danger: true,
      failureMessage: '任务操作失败',
      run: function () {
        return performGlobalAction(path, successMessage);
      },
    });
  }

  global.YunaFeatures = global.YunaFeatures || {};
  global.YunaFeatures.tasks = {
    init: init,
    activate: function () {
      var loaded = loadTasks();
      if (!streamConnected && !streamController) {
        startTaskStream();
      }
      return loaded;
    },
    refresh: function () {
      if (streamConnected) {
        return Promise.resolve();
      }
      return loadTasks({ silent: true });
    },
  };
})(window);
