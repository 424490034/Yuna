(function (global) {
  'use strict';

  var ctx = null;
  var ui = null;
  var elements = null;
  var selected = new Set();
  var tasks = [];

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
      button.textContent = busyText || '处理中';
      return;
    }
    button.disabled = false;
    if (button.dataset.idleText) {
      button.textContent = button.dataset.idleText;
      delete button.dataset.idleText;
    }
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
      ui.showError(
        errorNode,
        failure.error || failure.reason || '部分任务操作失败',
      );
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
    var status = elements.taskFilter.value;
    try {
      var payload = await ctx.api.request(
        '/api/tasks?status=' + encodeURIComponent(status),
      );
      tasks = payload && Array.isArray(payload.tasks) ? payload.tasks : [];
      var visible = new Set(
        tasks.map(function (task) {
          return task.gid;
        }),
      );
      Array.from(selected).forEach(function (gid) {
        if (!visible.has(gid)) {
          selected.delete(gid);
        }
      });
      ui.renderTasks(elements, tasks, selected);
      updateSelectionView();
    } catch (error) {
      tasks = [];
      elements.tbody.textContent = '';
      elements.empty.hidden = false;
      elements.table.hidden = true;
      ctx.reportError(error, elements.tasksError, '加载任务失败');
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
   * 执行单任务操作
   * @param action 操作
   * @param gid 任务 GID
   * @param trigger 触发按钮
   */
  async function runTaskAction(action, gid, trigger) {
    ui.clearError(elements.tasksError);
    if (action === 'select-files') {
      await openFileSelection(gid, trigger);
      return;
    }
    if (action === 'delete-files') {
      var confirmed = await ctx.dialogs.confirm(
        '将永久删除该任务及本地文件，且无法撤销。',
        { confirmLabel: '删除任务与文件', danger: true },
      );
      if (!confirmed) {
        return;
      }
    }
    if (action === 'remove') {
      var removeConfirmed = await ctx.dialogs.confirm('仅移除任务记录，保留本地文件。', {
        confirmLabel: '移除记录',
      });
      if (!removeConfirmed) {
        return;
      }
    }
    setButtonBusy(trigger, true);
    try {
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
            mode: trigger.dataset.mode || 'retry',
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
    } catch (error) {
      ctx.reportError(error, elements.tasksError, '任务操作失败');
    } finally {
      setButtonBusy(trigger, false);
    }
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
    if (config.confirmMessage) {
      var confirmed = await ctx.dialogs.confirm(config.confirmMessage, {
        confirmLabel: config.confirmLabel || '确认',
        danger: Boolean(config.danger),
      });
      if (!confirmed) {
        return;
      }
    }
    setButtonBusy(button, true);
    try {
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
      tasksTable: document.getElementById('tasks-table'),
      tasksBody: document.getElementById('tasks-body'),
      tasksEmpty: document.getElementById('tasks-empty'),
      table: document.getElementById('tasks-table'),
      tbody: document.getElementById('tasks-body'),
      empty: document.getElementById('tasks-empty'),
      tasksError: document.getElementById('tasks-error'),
      selectAll: document.getElementById('task-select-all'),
      selectedCount: document.getElementById('task-selected-count'),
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
      loadTasks();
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
        elements.clearStopped,
        '/api/tasks/clear-stopped',
        '将清理全部已停止任务记录，是否继续？',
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
        confirmMessage: '仅移除所选任务记录，保留本地文件。',
        confirmLabel: '移除记录',
        clearSelection: true,
      });
    });
    elements.batchStopSeeding.addEventListener('click', function () {
      runBatch(elements.batchStopSeeding, '/api/tasks/batch/stop-seeding', {});
    });
    elements.batchDeleteFiles.addEventListener('click', function () {
      runBatch(
        elements.batchDeleteFiles,
        '/api/tasks/batch/delete-files',
        { deleteFiles: true },
        {
          confirmMessage: '将永久删除所选任务及本地文件，且无法撤销。',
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
      await ctx.api.request(path, { method: 'POST' });
      ctx.notify(message);
      await loadTasks({ silent: true });
      ctx.refreshStats();
    } catch (error) {
      ctx.reportError(error, elements.tasksError, '任务操作失败');
    } finally {
      setButtonBusy(button, false);
    }
  }

  /**
   * 执行带确认的全局任务操作
   * @param button 触发按钮
   * @param path 接口路径
   * @param message 确认文本
   * @param successMessage 成功提示
   */
  async function confirmGlobalAction(button, path, message, successMessage) {
    var confirmed = await ctx.dialogs.confirm(message, {
      confirmLabel: '清理',
      danger: true,
    });
    if (!confirmed) {
      return;
    }
    await runGlobalAction(button, path, successMessage);
  }

  global.YunaFeatures = global.YunaFeatures || {};
  global.YunaFeatures.tasks = {
    init: init,
    activate: function () {
      return loadTasks();
    },
    refresh: function () {
      return loadTasks({ silent: true });
    },
  };
})(window);
