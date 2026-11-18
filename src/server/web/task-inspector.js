(function (global) {
  'use strict';

  var ui = global.YunaUi;

  /**
   * 读取可用标签页
   * @param task 任务数据
   * @returns 标签页定义
   */
  function readTabs(task) {
    var panels = global.YunaTaskInspectorPanels;
    var tabs = [{ id: 'options', label: '选项', build: panels.options }];
    var hasTrackers =
      Array.isArray(task.trackers) && task.trackers.length > 0;
    var hasPeers =
      task.isBt || (Array.isArray(task.peers) && task.peers.length > 0);
    var hasPieces = Boolean(task.pieces);
    if (hasTrackers || task.isBt) {
      tabs.push({ id: 'trackers', label: 'Tracker', build: panels.trackers });
    }
    if (hasPeers) {
      tabs.push({ id: 'peers', label: '节点', build: panels.peers });
    }
    tabs.push({ id: 'uris', label: '地址', build: panels.uris });
    tabs.push({ id: 'servers', label: '服务器', build: panels.servers });
    if (hasPieces) {
      tabs.push({ id: 'pieces', label: '分片', build: panels.pieces });
    }
    return tabs;
  }

  /**
   * 渲染指定标签页
   * @param root 根容器
   * @param tabs 标签页定义
   * @param index 激活序号
   * @param task 任务数据
   */
  function renderTab(root, tabs, index, task) {
    var buttons = Array.prototype.slice.call(
      root.querySelectorAll('.inspector__tab'),
    );
    buttons.forEach(function (button, current) {
      var active = current === index;
      button.classList.toggle('tab--active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    var panel = root.querySelector('.inspector__body');
    if (!panel) {
      return;
    }
    panel.textContent = '';
    panel.appendChild(tabs[index].build(task));
  }

  /**
   * 构建检查器主体
   * @param task 任务数据
   * @returns 检查器元素
   */
  function buildInspector(task) {
    var root = ui.el('div', 'inspector');
    var tabs = readTabs(task);
    var bar = ui.el('div', 'tabs inspector__tabs');
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', '任务检查器');
    var body = ui.el('div', 'inspector__body');
    root.appendChild(bar);
    root.appendChild(body);
    tabs.forEach(function (tab, index) {
      var button = ui.el('button', 'tab inspector__tab', tab.label);
      button.type = 'button';
      button.setAttribute('role', 'tab');
      button.addEventListener('click', function () {
        renderTab(root, tabs, index, task);
      });
      bar.appendChild(button);
    });
    renderTab(root, tabs, 0, task);
    return root;
  }

  /**
   * 读取任务检查器数据并填充弹窗
   * @param context 应用上下文
   * @param gid 任务 GID
   * @param body 弹窗主体
   * @returns 加载结果
   */
  async function loadInspector(context, gid, body) {
    body.textContent = '';
    body.appendChild(ui.el('p', 'hint', '正在加载任务检查器…'));
    try {
      var payload = await context.api.request(
        '/api/tasks/' + encodeURIComponent(gid) + '/inspector',
      );
      var task = payload && payload.task ? payload.task : null;
      if (!task) {
        throw new Error('任务不存在');
      }
      body.textContent = '';
      body.appendChild(buildInspector(task));
    } catch (error) {
      body.textContent = '';
      var alertNode = ui.el('div', 'alert');
      ui.showError(alertNode, error.message || '读取任务检查器失败');
      var retry = ui.el('button', 'button--ghost button--sm', '重试');
      retry.type = 'button';
      retry.addEventListener('click', function () {
        retry.disabled = true;
        retry.textContent = '加载中…';
        void loadInspector(context, gid, body);
      });
      body.appendChild(alertNode);
      body.appendChild(retry);
    }
  }

  /**
   * 打开任务检查器弹窗
   * @param context 应用上下文
   * @param gid 任务 GID
   * @returns 加载完成
   */
  async function openInspector(context, gid) {
    var body = ui.el('div', 'inspector-host');
    context.dialogs.open({
      title: '任务详情 · ' + gid,
      body: body,
      actions: [
        {
          label: '关闭',
          className: 'button--ghost',
          onClick: context.dialogs.close,
        },
      ],
    });
    await loadInspector(context, gid, body);
  }

  global.YunaTaskInspector = {
    build: buildInspector,
    open: openInspector,
  };
})(window);
