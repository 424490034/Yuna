(function (global) {
  'use strict';

  var STATUS_TEXT = {
    active: '下载中',
    waiting: '等待中',
    paused: '已暂停',
    error: '错误',
    complete: '已完成',
    removed: '已移除',
    seeding: '做种中',
  };

  var HISTORY_STATUS_TEXT = {
    complete: '已完成',
    error: '错误',
    removed: '已移除',
  };

  var NOTIFICATION_CATEGORY_TEXT = {
    'task-complete': '任务完成',
    'task-error': '任务失败',
    'task-add': '添加任务',
    engine: '引擎',
    tracker: 'Tracker',
    plugin: '插件',
  };

  var NOTIFICATION_SEVERITY_TEXT = {
    info: '信息',
    warning: '警告',
    error: '错误',
  };

  var PLUGIN_SIGNATURE_TEXT = {
    verified: '签名已验证',
    missing: '未签名',
    invalid: '签名无效',
    untrusted: '签名不受信任',
    error: '签名检查失败',
  };

  var MEDIA_STATUS_TEXT = {
    queued: '排队中',
    downloading: '下载中',
    paused: '已暂停',
    merging: '合并中',
    completed: '已完成',
    failed: '失败',
    cancelled: '已取消',
  };

  /**
   * 格式化字节数
   * @param value 字节数
   * @returns 展示文本
   */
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

  /**
   * 格式化速度
   * @param value 字节每秒
   * @returns 展示文本
   */
  function formatSpeed(value) {
    return formatBytes(value) + '/s';
  }

  /**
   * 格式化百分比
   * @param value 百分比
   * @returns 展示文本
   */
  function formatPercent(value) {
    if (value === null || value === undefined) {
      return '--';
    }
    var number = Number(value);
    if (!Number.isFinite(number)) {
      return '--';
    }
    return number.toFixed(1) + '%';
  }

  /**
   * 格式化时间戳
   * @param value 毫秒时间戳
   * @returns 展示文本
   */
  function formatTime(value) {
    var number = Number(value);
    if (!Number.isFinite(number) || number <= 0) {
      return '--';
    }
    return new Date(number).toLocaleString();
  }

  /**
   * 字节转换为兆字节
   * @param value 字节数
   * @returns 兆字节数值
   */
  function bytesToMegabytes(value) {
    var number = Number(value);
    if (!Number.isFinite(number) || number <= 0) {
      return 0;
    }
    return Math.round((number / (1024 * 1024)) * 100) / 100;
  }

  /**
   * 兆字节转换为字节
   * @param value 兆字节
   * @returns 字节数
   */
  function megabytesToBytes(value) {
    var number = Number(value);
    if (!Number.isFinite(number) || number <= 0) {
      return 0;
    }
    return Math.round(number * 1024 * 1024);
  }

  /**
   * 读取任务状态文本
   * @param status 状态
   * @returns 中文文本
   */
  function statusText(status) {
    return STATUS_TEXT[status] || status || '未知';
  }

  /**
   * 读取历史状态文本
   * @param status 状态
   * @returns 中文文本
   */
  function historyStatusText(status) {
    return HISTORY_STATUS_TEXT[status] || statusText(status);
  }

  /**
   * 读取通知分类文本
   * @param category 分类
   * @returns 中文文本
   */
  function notificationCategoryText(category) {
    return NOTIFICATION_CATEGORY_TEXT[category] || category || '未知';
  }

  /**
   * 读取通知级别文本
   * @param severity 级别
   * @returns 中文文本
   */
  function notificationSeverityText(severity) {
    return NOTIFICATION_SEVERITY_TEXT[severity] || severity || '未知';
  }

  /**
   * 读取插件签名状态文本
   * @param status 签名状态
   * @returns 中文文本
   */
  function pluginSignatureText(status) {
    return PLUGIN_SIGNATURE_TEXT[status] || status || '未知';
  }

  /**
   * 读取媒体任务状态文本
   * @param status 状态
   * @returns 中文文本
   */
  function mediaStatusText(status) {
    return MEDIA_STATUS_TEXT[status] || status || '未知';
  }

  /**
   * 判断任务是否处于终态
   * @param status 状态
   * @returns 是否终态
   */
  function isStoppedStatus(status) {
    return status === 'complete' || status === 'removed' || status === 'error';
  }

  /**
   * 根据状态返回徽标样式
   * @param status 状态
   * @returns CSS 类名
   */
  function statusBadgeClass(status) {
    if (status === 'active' || status === 'seeding') {
      return 'badge badge--ok';
    }
    if (status === 'error' || status === 'failed') {
      return 'badge badge--error';
    }
    if (status === 'paused' || status === 'waiting' || status === 'queued') {
      return 'badge badge--warn';
    }
    return 'badge';
  }

  /**
   * 创建元素
   * @param tag 标签
   * @param className 类名
   * @param text 文本
   * @returns 元素
   */
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== undefined && text !== null) {
      node.textContent = String(text);
    }
    return node;
  }

  /**
   * 创建徽标
   * @param text 文本
   * @param className 类名
   * @returns 徽标元素
   */
  function badge(text, className) {
    return el('span', className || 'badge', text);
  }

  /**
   * 创建操作按钮
   * @param label 按钮文本
   * @param className 样式类
   * @param action 操作标识
   * @param gid 任务标识
   * @param extra 额外数据
   * @returns 按钮元素
   */
  function actionButton(label, className, action, gid, extra) {
    var button = el('button', className || 'button--ghost button--sm', label);
    button.type = 'button';
    button.dataset.action = action;
    if (gid) {
      button.dataset.gid = gid;
    }
    if (extra) {
      Object.keys(extra).forEach(function (key) {
        button.dataset[key] = extra[key];
      });
    }
    return button;
  }

  /**
   * 显示错误文本
   * @param element 错误容器
   * @param message 文本
   */
  function showError(element, message) {
    if (!element) {
      return;
    }
    element.textContent = message;
    element.hidden = false;
  }

  /**
   * 清空错误文本
   * @param element 错误容器
   */
  function clearError(element) {
    if (!element) {
      return;
    }
    element.textContent = '';
    element.hidden = true;
  }

  /**
   * 设置引擎状态
   * @param element 状态容器
   * @param textElement 文本容器
   * @param kind 状态类型
   * @param text 文本
   */
  function setStatus(element, textElement, kind, text) {
    if (element) {
      element.className = 'status status--' + kind;
    }
    if (textElement) {
      textElement.textContent = text;
    }
  }

  /**
   * 渲染全局统计
   * @param elements 元素集合
   * @param stats 统计数据
   */
  function renderStats(elements, stats) {
    var value = stats || {};
    elements.statDownload.textContent = formatSpeed(value.downloadSpeed);
    elements.statUpload.textContent = formatSpeed(value.uploadSpeed);
    elements.statActive.textContent = String(value.numActive || 0);
    elements.statWaiting.textContent = String(value.numWaiting || 0);
    elements.statStopped.textContent = String(value.numStopped || 0);
  }

  /**
   * 创建进度条
   * @param task 任务
   * @returns 进度元素
   */
  function buildProgress(task) {
    var progress = el('div', 'progress');
    var track = el('div', 'progress__track');
    var bar = el('div', 'progress__bar');
    var raw = task.progress;
    var hasValue =
      raw !== null &&
      raw !== undefined &&
      Number.isFinite(Number(raw));
    var percent = hasValue ? Number(raw) : 0;
    var clamped = Math.max(0, Math.min(100, percent));
    bar.style.width = clamped + '%';
    track.appendChild(bar);
    progress.appendChild(track);
    progress.appendChild(el('span', 'progress__text', formatPercent(raw)));
    progress.setAttribute('role', 'progressbar');
    progress.setAttribute('aria-valuemin', '0');
    progress.setAttribute('aria-valuemax', '100');
    if (hasValue) {
      progress.setAttribute('aria-valuenow', String(clamped));
      progress.setAttribute('aria-valuetext', formatPercent(clamped));
    } else {
      progress.setAttribute('aria-valuetext', '未知');
    }
    progress.setAttribute(
      'aria-label',
      (task.name || task.gid || '任务') + ' 下载进度',
    );
    return progress;
  }

  /**
   * 创建任务操作区
   * @param task 任务
   * @returns 操作容器
   */
  function buildTaskActions(task) {
    var actions = el('div', 'row-actions');
    if (task.status === 'paused') {
      actions.appendChild(
        actionButton('恢复', 'button--ghost button--sm', 'resume', task.gid),
      );
    } else if (!isStoppedStatus(task.status)) {
      actions.appendChild(
        actionButton('暂停', 'button--ghost button--sm', 'pause', task.gid),
      );
    }
    actions.appendChild(
      actionButton('详情', 'button--ghost button--sm', 'inspector', task.gid),
    );
    if (task.isBt) {
      actions.appendChild(
        actionButton(
          '选择文件',
          'button--ghost button--sm',
          'select-files',
          task.gid,
        ),
      );
    }
    if (isStoppedStatus(task.status)) {
      actions.appendChild(
        actionButton('重试', 'button--ghost button--sm', 'readd', task.gid, {
          mode: 'retry',
        }),
      );
    }
    actions.appendChild(
      actionButton('移除', 'button--danger button--sm', 'remove', task.gid),
    );
    actions.appendChild(
      actionButton(
        '删除文件',
        'button--danger button--sm',
        'delete-files',
        task.gid,
      ),
    );
    Array.prototype.forEach.call(
      actions.querySelectorAll('button'),
      function (button) {
        button.setAttribute(
          'aria-label',
          button.textContent + ' ' + (task.name || task.gid || '任务'),
        );
      },
    );
    return actions;
  }

  /**
   * 创建任务行
   * @param task 任务
   * @param selected 是否选中
   * @returns 行元素
   */
  function buildTaskRow(task, selected) {
    var row = el('tr');
    row.dataset.gid = task.gid;

    var selectCell = el('td', 'cell-select');
    var checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'row-checkbox';
    checkbox.dataset.selectGid = task.gid;
    checkbox.checked = Boolean(selected);
    checkbox.setAttribute(
      'aria-label',
      '选择任务 ' + (task.name || task.gid || '任务'),
    );
    selectCell.appendChild(checkbox);
    row.appendChild(selectCell);

    var nameCell = el('td');
    var nameLine = el('div', 'task-name-line');
    nameLine.appendChild(el('span', 'task-name', task.name || task.gid));
    nameLine.appendChild(
      badge(statusText(task.status), statusBadgeClass(task.status)),
    );
    nameCell.appendChild(nameLine);
    nameCell.appendChild(el('span', 'task-dir', task.dir || ''));
    if (task.isBt && task.metadataReady === false) {
      nameCell.appendChild(
        badge('元数据未就绪', 'badge badge--warn'),
      );
    }
    row.appendChild(nameCell);

    var progressCell = el('td');
    progressCell.appendChild(buildProgress(task));
    row.appendChild(progressCell);

    var sizeCell = el('td', 'cell-size');
    sizeCell.textContent =
      task.totalLength > 0
        ? formatBytes(task.completedLength) + ' / ' + formatBytes(task.totalLength)
        : '-';
    row.appendChild(sizeCell);

    var speedCell = el('td', 'cell-size');
    speedCell.textContent = formatSpeed(task.downloadSpeed);
    row.appendChild(speedCell);

    var actionCell = el('td');
    actionCell.appendChild(buildTaskActions(task));
    row.appendChild(actionCell);

    return row;
  }

  /**
   * 渲染任务列表
   * @param elements 元素集合
   * @param tasks 任务列表
   * @param selected 已选任务集合
   */
  function renderTasks(elements, tasks, selected) {
    elements.tbody.textContent = '';
    var list = Array.isArray(tasks) ? tasks : [];
    var hasTasks = list.length > 0;
    elements.empty.hidden = hasTasks;
    elements.table.hidden = !hasTasks;
    elements.table.setAttribute('aria-rowcount', String(list.length + 1));
    elements.table.setAttribute('aria-colcount', '6');
    list.forEach(function (task) {
      elements.tbody.appendChild(
        buildTaskRow(task, selected && selected.has(task.gid)),
      );
    });
  }

  /**
   * 读取文件并转换为 base64
   * @param file 浏览器文件对象
   * @returns base64 字符串
   */
  function readFileBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () {
        reject(new Error('读取文件失败'));
      };
      reader.onload = function () {
        var result = String(reader.result || '');
        var comma = result.indexOf(',');
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.readAsDataURL(file);
    });
  }

  global.YunaUi = {
    formatBytes: formatBytes,
    formatSpeed: formatSpeed,
    formatPercent: formatPercent,
    formatTime: formatTime,
    bytesToMegabytes: bytesToMegabytes,
    megabytesToBytes: megabytesToBytes,
    statusText: statusText,
    historyStatusText: historyStatusText,
    notificationCategoryText: notificationCategoryText,
    notificationSeverityText: notificationSeverityText,
    pluginSignatureText: pluginSignatureText,
    mediaStatusText: mediaStatusText,
    isStoppedStatus: isStoppedStatus,
    statusBadgeClass: statusBadgeClass,
    el: el,
    badge: badge,
    actionButton: actionButton,
    showError: showError,
    clearError: clearError,
    setStatus: setStatus,
    renderStats: renderStats,
    buildProgress: buildProgress,
    buildTaskRow: buildTaskRow,
    renderTasks: renderTasks,
    readFileBase64: readFileBase64,
  };
})(window);
