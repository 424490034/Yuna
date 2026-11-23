(function (global) {
  'use strict';

  var ui = global.YunaUi;

  /** 检查器实例序号，用于生成唯一标识 */
  var inspectorSeq = 0;

  /** 支持的方向键 */
  var TAB_KEYS = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];

  /**
   * 读取可用标签页
   * @param task 任务数据
   * @param options 检查器选项
   * @returns 标签页定义
   */
  function readTabs(task, options) {
    var panels = global.YunaTaskInspectorPanels;
    var tabs = [{ id: 'options', label: '选项', build: panels.options }];
    var hasTrackers =
      Array.isArray(task.trackers) && task.trackers.length > 0;
    var hasPeers =
      task.isBt || (Array.isArray(task.peers) && task.peers.length > 0);
    var hasPieces = Boolean(task.pieces);
    var hasFiles = Array.isArray(task.files) && task.files.length > 0;
    if (hasTrackers || task.isBt) {
      tabs.push({ id: 'trackers', label: 'Tracker', build: panels.trackers });
    }
    if (hasPeers) {
      tabs.push({ id: 'peers', label: '节点', build: panels.peers });
    }
    if (hasFiles && options && options.nas) {
      tabs.push({ id: 'files', label: '文件', build: panels.files });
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
   * @param options 检查器选项
   */
  function renderTab(root, tabs, index, task, options) {
    var buttons = Array.prototype.slice.call(
      root.querySelectorAll('.inspector__tab'),
    );
    buttons.forEach(function (button, current) {
      var active = current === index;
      button.classList.toggle('tab--active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.setAttribute('tabindex', active ? '0' : '-1');
    });
    var panel = root.querySelector('.inspector__body');
    var activeButton = buttons[index];
    if (!panel) {
      return;
    }
    if (activeButton) {
      panel.setAttribute('aria-labelledby', activeButton.id);
    }
    panel.textContent = '';
    panel.appendChild(tabs[index].build(task, options));
  }

  /**
   * 聚焦目标标签并切换面板
   * @param root 根容器
   * @param tabs 标签页定义
   * @param index 目标序号
   * @param task 任务数据
   * @param options 检查器选项
   */
  function focusTab(root, tabs, index, task, options) {
    var buttons = root.querySelectorAll('.inspector__tab');
    var target = buttons[index];
    if (!target) {
      return;
    }
    target.focus();
    renderTab(root, tabs, index, task, options);
  }

  /**
   * 处理标签页键盘导航
   * @param event 键盘事件
   * @param root 根容器
   * @param tabs 标签页定义
   * @param index 当前序号
   * @param task 任务数据
   * @param options 检查器选项
   */
  function handleTabKey(event, root, tabs, index, task, options) {
    if (TAB_KEYS.indexOf(event.key) < 0) {
      return;
    }
    event.preventDefault();
    var total = tabs.length;
    var next = index;
    if (event.key === 'Home') {
      next = 0;
    } else if (event.key === 'End') {
      next = total - 1;
    } else if (event.key === 'ArrowRight') {
      next = (index + 1) % total;
    } else {
      next = (index - 1 + total) % total;
    }
    focusTab(root, tabs, next, task, options);
  }

  /**
   * 构建检查器主体
   * @param task 任务数据
   * @param options 检查器选项
   * @returns 检查器元素
   */
  function buildInspector(task, options) {
    var root = ui.el('div', 'inspector');
    var tabs = readTabs(task, options);
    inspectorSeq += 1;
    var panelId = 'inspector-panel-' + inspectorSeq;
    var bar = ui.el('div', 'tabs inspector__tabs');
    bar.setAttribute('role', 'tablist');
    bar.setAttribute('aria-label', '任务检查器');
    bar.setAttribute('aria-orientation', 'horizontal');
    var body = ui.el('div', 'inspector__body');
    body.id = panelId;
    body.setAttribute('role', 'tabpanel');
    body.setAttribute('tabindex', '0');
    root.appendChild(bar);
    root.appendChild(body);
    tabs.forEach(function (tab, index) {
      var button = ui.el('button', 'tab inspector__tab', tab.label);
      button.type = 'button';
      button.id = panelId + '-tab-' + index;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-controls', panelId);
      button.setAttribute('tabindex', index === 0 ? '0' : '-1');
      button.addEventListener('click', function () {
        renderTab(root, tabs, index, task, options);
      });
      button.addEventListener('keydown', function (event) {
        handleTabKey(event, root, tabs, index, task, options);
      });
      bar.appendChild(button);
    });
    renderTab(root, tabs, 0, task, options);
    return root;
  }

  /**
   * 探测当前是否为 NAS 模式
   * @param context 应用上下文
   * @returns 是否为 NAS 模式
   */
  async function detectNas(context) {
    try {
      var status = await context.api.request('/api/nas/status');
      return Boolean(status && status.mode === 'nas');
    } catch (_error) {
      return false;
    }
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
      var results = await Promise.all([
        context.api.request(
          '/api/tasks/' + encodeURIComponent(gid) + '/inspector',
        ),
        detectNas(context),
      ]);
      var payload = results[0];
      var task = payload && payload.task ? payload.task : null;
      if (!task) {
        throw new Error('任务不存在');
      }
      body.textContent = '';
      body.appendChild(buildInspector(task, { gid: gid, nas: results[1] }));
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
      title: ui.t('任务详情 · {gid}', { gid: gid }),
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
