(function (global) {
  'use strict';

  var ui = global.YunaUi;

  /** 地址状态文本 */
  var URI_STATUS_TEXT = {
    used: '已使用',
    waiting: '等待中',
    unused: '未使用',
  };

  /**
   * 安全转换展示文本
   * @param value 原始值
   * @returns 展示文本
   */
  function toText(value) {
    if (value === undefined || value === null) {
      return '';
    }
    return String(value);
  }

  /**
   * 创建空状态提示
   * @param text 提示文本
   * @returns 提示元素
   */
  function buildEmpty(text) {
    return ui.el('p', 'hint inspector__empty', text);
  }

  /**
   * 创建检查器表格
   * @param headers 表头
   * @param rows 行数据
   * @returns 表格元素
   */
  function buildTable(headers, rows) {
    var wrap = ui.el('div', 'table-wrap');
    var table = ui.el('table', 'inspector__table');
    var head = ui.el('thead');
    var headRow = ui.el('tr');
    headers.forEach(function (header) {
      var cell = ui.el('th', '', header);
      cell.setAttribute('scope', 'col');
      headRow.appendChild(cell);
    });
    head.appendChild(headRow);
    table.appendChild(head);
    var body = ui.el('tbody');
    rows.forEach(function (row) {
      var tr = ui.el('tr');
      row.forEach(function (cell) {
        tr.appendChild(ui.el('td', 'inspector__mono', cell));
      });
      body.appendChild(tr);
    });
    table.appendChild(body);
    wrap.appendChild(table);
    return wrap;
  }

  /**
   * 创建摘要行
   * @param rows 摘要数据
   * @returns 摘要元素
   */
  function buildSummary(rows) {
    var list = ui.el('div', 'status-list');
    rows.forEach(function (row) {
      var line = ui.el('div', 'status-line');
      line.appendChild(ui.el('span', 'status-line__label', row.label));
      line.appendChild(ui.el('span', 'status-line__value', row.value));
      list.appendChild(line);
    });
    return list;
  }

  /**
   * 构建 Tracker 面板
   * @param task 任务数据
   * @returns 面板元素
   */
  function buildTrackers(task) {
    var list = Array.isArray(task.trackers) ? task.trackers : [];
    if (list.length === 0) {
      return buildEmpty('暂无 Tracker 数据');
    }
    return buildTable(
      ['Tracker', '层级'],
      list.map(function (item) {
        return [toText(item.uri), toText(item.tier)];
      }),
    );
  }

  /**
   * 构建节点面板
   * @param task 任务数据
   * @returns 面板元素
   */
  function buildPeers(task) {
    var list = Array.isArray(task.peers) ? task.peers : [];
    if (list.length === 0) {
      return buildEmpty('暂无对等节点数据');
    }
    return buildTable(
      ['节点', '地址', '端口', '下载', '上传', '状态'],
      list.map(function (item) {
        return [
          toText(item.peerId),
          toText(item.ip),
          toText(item.port),
          ui.formatSpeed(item.downloadSpeed),
          ui.formatSpeed(item.uploadSpeed),
          item.seeder ? '做种中' : item.peerChoking ? '限流' : '正常',
        ];
      }),
    );
  }

  /**
   * 构建服务器面板
   * @param task 任务数据
   * @returns 面板元素
   */
  function buildServers(task) {
    var list = Array.isArray(task.servers) ? task.servers : [];
    if (list.length === 0) {
      return buildEmpty('暂无下载服务器数据');
    }
    return buildTable(
      ['文件', '声明地址', '实际地址', '速度'],
      list.map(function (item) {
        return [
          toText(item.index),
          toText(item.uri),
          toText(item.currentUri),
          ui.formatSpeed(item.downloadSpeed),
        ];
      }),
    );
  }

  /**
   * 构建选项面板
   * @param task 任务数据
   * @returns 面板元素
   */
  function buildOptions(task) {
    var options = task.options && typeof task.options === 'object' ? task.options : {};
    var keys = Object.keys(options);
    if (keys.length === 0) {
      return buildEmpty('暂无任务选项数据');
    }
    return buildTable(
      ['选项', '值'],
      keys.map(function (key) {
        return [key, toText(options[key])];
      }),
    );
  }

  /**
   * 构建地址面板
   * @param task 任务数据
   * @returns 面板元素
   */
  function buildUris(task) {
    var list = Array.isArray(task.uris) ? task.uris : [];
    if (list.length === 0) {
      return buildEmpty('暂无任务地址数据');
    }
    return buildTable(
      ['地址', '状态'],
      list.map(function (item) {
        var status = URI_STATUS_TEXT[item.status] || toText(item.status);
        return [toText(item.uri), status];
      }),
    );
  }

  /**
   * 读取文件展示名
   * @param filePath 文件路径
   * @returns 展示名
   */
  function fileName(filePath) {
    return String(filePath || '').split(/[\\/]/).pop() || String(filePath || '');
  }

  /**
   * 构建文件内容地址
   * @param gid 任务 GID
   * @param index 文件序号
   * @param disposition 处置方式
   * @returns 内容地址
   */
  function buildContentUrl(gid, index, disposition) {
    var path =
      '/api/nas/tasks/' +
      encodeURIComponent(gid) +
      '/files/' +
      encodeURIComponent(String(index)) +
      '/content?disposition=' +
      disposition;
    return global.YunaApi && typeof global.YunaApi.withBase === 'function'
      ? global.YunaApi.withBase(path)
      : path;
  }

  /**
   * 打开或下载文件
   * @param gid 任务 GID
   * @param index 文件序号
   * @param disposition 处置方式
   */
  function openFile(gid, index, disposition) {
    var url = buildContentUrl(gid, index, disposition);
    if (disposition === 'attachment') {
      var link = document.createElement('a');
      link.href = url;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      return;
    }
    global.open(url, '_blank', 'noopener');
  }

  /**
   * 构建文件面板
   * @param task 任务数据
   * @param options 面板选项
   * @returns 面板元素
   */
  function buildFiles(task, options) {
    var files = Array.isArray(task.files) ? task.files : [];
    if (files.length === 0) {
      return buildEmpty('暂无任务文件数据');
    }
    var list = ui.el('div', 'file-select__list');
    files.forEach(function (file) {
      var item = ui.el('div', 'file-select__item');
      var info = ui.el('div', 'file-select__info');
      info.appendChild(
        ui.el('span', 'file-select__name', fileName(file.path)),
      );
      info.appendChild(
        ui.el(
          'span',
          'file-select__meta',
          '序号 ' +
            toText(file.index) +
            ' · ' +
            ui.formatBytes(file.length) +
            ' · 已完成 ' +
            ui.formatBytes(file.completedLength),
        ),
      );
      item.appendChild(info);
      if (options && options.nas && options.gid) {
        var actions = ui.el('div', 'file-select__actions');
        var openButton = ui.el('button', 'button--ghost button--sm', '打开');
        openButton.type = 'button';
        openButton.addEventListener('click', function () {
          openFile(options.gid, file.index, 'inline');
        });
        var downloadButton = ui.el(
          'button',
          'button--ghost button--sm',
          '下载',
        );
        downloadButton.type = 'button';
        downloadButton.addEventListener('click', function () {
          openFile(options.gid, file.index, 'attachment');
        });
        actions.appendChild(openButton);
        actions.appendChild(downloadButton);
        item.appendChild(actions);
      }
      list.appendChild(item);
    });
    return list;
  }

  /**
   * 构建分片面板
   * @param task 任务数据
   * @returns 面板元素
   */
  function buildPieces(task) {
    var pieces = task.pieces;
    if (!pieces) {
      return buildEmpty('暂无分片位图数据');
    }
    var container = ui.el('div', 'inspector__pieces');
    var completed =
      pieces.completedPieces === undefined
        ? '--'
        : pieces.completedPieces + ' / ' + pieces.numPieces;
    container.appendChild(
      buildSummary([
        { label: '分片长度', value: ui.formatBytes(pieces.pieceLength) },
        { label: '分片总数', value: toText(pieces.numPieces) },
        { label: '已完成分片', value: completed },
      ]),
    );
    container.appendChild(ui.el('p', 'hint', '分片位图（十六进制）'));
    container.appendChild(ui.el('pre', 'pre', toText(pieces.bitfield) || '--'));
    if (pieces.bitfieldTruncated) {
      container.appendChild(ui.el('p', 'hint', '位图过长，已截断显示'));
    }
    return container;
  }

  global.YunaTaskInspectorPanels = {
    trackers: buildTrackers,
    peers: buildPeers,
    servers: buildServers,
    options: buildOptions,
    uris: buildUris,
    pieces: buildPieces,
    files: buildFiles,
  };
})(window);
