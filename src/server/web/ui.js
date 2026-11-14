(function () {
  'use strict';

  function formatBytes(value) {
    var number = Number(value);
    if (!Number.isFinite(number) || number <= 0) {
      return '0 B';
    }
    var units = ['B', 'KB', 'MB', 'GB', 'TB'];
    var index = 0;
    while (number >= 1024 && index < units.length - 1) {
      number = number / 1024;
      index += 1;
    }
    return number.toFixed(index === 0 ? 0 : 1) + ' ' + units[index];
  }

  function statusText(status) {
    var map = {
      active: '下载中',
      waiting: '等待中',
      paused: '已暂停',
      error: '错误',
      complete: '已完成',
      removed: '已移除',
      seeding: '做种中',
    };
    return map[status] || status || '未知';
  }

  function setStatus(element, textElement, kind, text) {
    element.className = 'status status--' + kind;
    textElement.textContent = text;
  }

  function showError(element, message) {
    element.textContent = message;
    element.hidden = false;
  }

  function clearError(element) {
    element.textContent = '';
    element.hidden = true;
  }

  function renderStats(elements, stats) {
    var value = stats || {};
    elements.statDownload.textContent = formatBytes(value.downloadSpeed) + '/s';
    elements.statUpload.textContent = formatBytes(value.uploadSpeed) + '/s';
    elements.statActive.textContent = String(value.numActive || 0);
    elements.statWaiting.textContent = String(value.numWaiting || 0);
    elements.statStopped.textContent = String(value.numStopped || 0);
  }

  function buildProgress(task) {
    var progress = document.createElement('div');
    progress.className = 'progress';
    var track = document.createElement('div');
    track.className = 'progress__track';
    var bar = document.createElement('div');
    bar.className = 'progress__bar';
    var percent = task.progress === null ? 0 : task.progress;
    bar.style.width = Math.max(0, Math.min(100, percent)) + '%';
    track.appendChild(bar);
    var text = document.createElement('span');
    text.className = 'progress__text';
    text.textContent =
      task.progress === null ? '--' : task.progress.toFixed(1) + '%';
    progress.appendChild(track);
    progress.appendChild(text);
    return progress;
  }

  function buildActionButton(label, className, onClick) {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.textContent = label;
    button.addEventListener('click', onClick);
    return button;
  }

  function buildTaskActions(task, handlers) {
    var actions = document.createElement('div');
    actions.className = 'actions';
    var stopped =
      task.status === 'complete' ||
      task.status === 'removed' ||
      task.status === 'error';

    if (task.status === 'paused') {
      actions.appendChild(
        buildActionButton('恢复', 'button--ghost button--sm', function () {
          handlers.resume(task.gid, this);
        }),
      );
    } else if (!stopped) {
      actions.appendChild(
        buildActionButton('暂停', 'button--ghost button--sm', function () {
          handlers.pause(task.gid, this);
        }),
      );
    }

    actions.appendChild(
      buildActionButton(
        stopped ? '清除' : '删除',
        'button--danger button--sm',
        function () {
          handlers.remove(task.gid, this);
        },
      ),
    );
    return actions;
  }

  function buildTaskRow(task, handlers) {
    var row = document.createElement('tr');

    var nameCell = document.createElement('td');
    var name = document.createElement('span');
    name.className = 'task-name';
    name.textContent = task.name || task.gid;
    var dir = document.createElement('span');
    dir.className = 'task-dir';
    dir.textContent = task.dir || '';
    nameCell.appendChild(name);
    nameCell.appendChild(dir);
    row.appendChild(nameCell);

    var statusCell = document.createElement('td');
    var status = document.createElement('span');
    status.className = 'task-status';
    status.textContent = statusText(task.status);
    if (task.errorMessage) {
      status.title = task.errorMessage;
    }
    statusCell.appendChild(status);
    row.appendChild(statusCell);

    var progressCell = document.createElement('td');
    progressCell.appendChild(buildProgress(task));
    row.appendChild(progressCell);

    var sizeCell = document.createElement('td');
    sizeCell.textContent =
      task.totalLength > 0
        ? formatBytes(task.completedLength) +
          ' / ' +
          formatBytes(task.totalLength)
        : '-';
    row.appendChild(sizeCell);

    var speedCell = document.createElement('td');
    speedCell.textContent = formatBytes(task.downloadSpeed) + '/s';
    row.appendChild(speedCell);

    var actionCell = document.createElement('td');
    actionCell.appendChild(buildTaskActions(task, handlers));
    row.appendChild(actionCell);

    return row;
  }

  function renderTasks(elements, tasks, handlers) {
    elements.tbody.textContent = '';
    var list = Array.isArray(tasks) ? tasks : [];
    elements.empty.hidden = list.length > 0;
    elements.table.hidden = list.length === 0;
    list.forEach(function (task) {
      elements.tbody.appendChild(buildTaskRow(task, handlers));
    });
  }

  window.YunaUi = {
    formatBytes: formatBytes,
    setStatus: setStatus,
    showError: showError,
    clearError: clearError,
    renderStats: renderStats,
    renderTasks: renderTasks,
  };
})();
