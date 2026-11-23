(function (global) {
  'use strict';

  var ui = global.YunaUi;
  var modal = null;
  var titleNode = null;
  var bodyNode = null;
  var actionsNode = null;
  var closeNode = null;
  var backdropNode = null;
  var panelNode = null;
  var onCloseHandler = null;
  var lastFocused = null;
  var blocking = false;

  /** 可聚焦元素选择器 */
  var FOCUSABLE =
    'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  /**
   * 读取弹窗内可聚焦元素
   * @returns 元素列表
   */
  function focusableElements() {
    if (!modal) {
      return [];
    }
    return Array.prototype.slice
      .call(modal.querySelectorAll(FOCUSABLE))
      .filter(function (node) {
        return !node.closest('[hidden]');
      });
  }

  /**
   * 将焦点收回弹窗
   */
  function pullFocusIntoModal() {
    var items = focusableElements();
    var target = items.length > 0 ? items[0] : panelNode;
    if (target && typeof target.focus === 'function') {
      target.focus();
    }
  }

  /**
   * 恢复打开弹窗前的焦点
   */
  function restoreFocus() {
    if (
      lastFocused &&
      lastFocused.isConnected &&
      !lastFocused.disabled &&
      !lastFocused.closest('[hidden]') &&
      typeof lastFocused.focus === 'function'
    ) {
      lastFocused.focus();
      return;
    }
    var main = document.getElementById('main-content');
    if (main && typeof main.focus === 'function') {
      main.focus();
    }
  }

  /**
   * 初始化弹窗元素引用
   */
  function ensureElements() {
    if (modal) {
      return;
    }
    modal = document.getElementById('modal');
    titleNode = document.getElementById('modal-title');
    bodyNode = document.getElementById('modal-body');
    actionsNode = document.getElementById('modal-actions');
    closeNode = document.getElementById('modal-close');
    backdropNode = document.getElementById('modal-backdrop');
    panelNode = modal.querySelector('.modal__panel');
    closeNode.addEventListener('click', function () {
      close();
    });
    backdropNode.addEventListener('click', function () {
      close();
    });
    document.addEventListener('focusin', function (event) {
      if (!modal || modal.hidden || !panelNode) {
        return;
      }
      if (!panelNode.contains(event.target)) {
        pullFocusIntoModal();
      }
    });
    document.addEventListener('keydown', function (event) {
      if (!modal || modal.hidden) {
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab') {
        return;
      }
      var items = focusableElements();
      if (items.length === 0) {
        event.preventDefault();
        pullFocusIntoModal();
        return;
      }
      var first = items[0];
      var last = items[items.length - 1];
      if (!panelNode.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
        return;
      }
      if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
  }

  /**
   * 关闭弹窗
   */
  function close() {
    if (!modal || modal.hidden || blocking) {
      return;
    }
    modal.hidden = true;
    titleNode.textContent = '';
    bodyNode.textContent = '';
    actionsNode.textContent = '';
    restoreFocus();
    lastFocused = null;
    var handler = onCloseHandler;
    onCloseHandler = null;
    if (handler) {
      handler();
    }
  }

  /**
   * 打开弹窗
   * @param options 弹窗选项
   */
  function open(options) {
    ensureElements();
    lastFocused = document.activeElement;
    var config = options || {};
    titleNode.textContent = config.title || '操作';
    bodyNode.textContent = '';
    actionsNode.textContent = '';
    onCloseHandler = config.onClose || null;
    if (config.body) {
      bodyNode.appendChild(config.body);
    }
    (config.actions || []).forEach(function (action) {
      var button = ui.el(
        'button',
        action.className || 'button--ghost',
        action.label,
      );
      button.type = 'button';
      button.addEventListener('click', function () {
        if (typeof action.onClick === 'function') {
          action.onClick();
        }
      });
      actionsNode.appendChild(button);
    });
    modal.hidden = false;
    window.setTimeout(function () {
      if (config.focus) {
        config.focus.focus();
        return;
      }
      pullFocusIntoModal();
    }, 0);
  }

  /**
   * 展示 JSON 内容
   * @param title 标题
   * @param value 内容
   */
  function openJson(title, value) {
    var pre = ui.el('pre', 'pre', JSON.stringify(value, null, 2));
    open({
      title: title,
      body: pre,
      actions: [
        {
          label: '关闭',
          className: 'button--ghost',
          onClick: close,
        },
      ],
    });
  }

  /**
   * 通用确认弹窗
   * @param message 提示文本
   * @param options 选项
   * @returns 是否确认
   */
  function confirmAction(message, options) {
    var config = options || {};
    return new Promise(function (resolve) {
      var settled = false;
      var busy = false;
      var confirmButton = null;
      var cancelButton = null;
      var confirmLabel = config.confirmLabel || '确认';
      var loadingLabel = config.loadingLabel || '处理中';
      var body = ui.el('div', 'confirm-body');
      body.appendChild(ui.el('p', 'modal__message', message));
      var errorNode = ui.el('div', 'alert');
      errorNode.hidden = true;
      body.appendChild(errorNode);

      /**
       * 切换确认框忙碌状态
       * @param value 是否处理中
       */
      function setBusy(value) {
        busy = value;
        blocking = value;
        if (confirmButton) {
          confirmButton.disabled = value;
          confirmButton.textContent = value ? loadingLabel : confirmLabel;
          confirmButton.setAttribute('aria-busy', value ? 'true' : 'false');
        }
        if (cancelButton) {
          cancelButton.disabled = value;
        }
        if (closeNode) {
          closeNode.disabled = value;
        }
      }

      /**
       * 完成确认并关闭弹窗
       * @param value 是否确认
       */
      function finish(value) {
        if (settled) {
          return;
        }
        settled = true;
        blocking = false;
        close();
        resolve(value);
      }

      /**
       * 展示执行失败信息并保留弹窗
       * @param error 错误
       */
      function showFailure(error) {
        var detail =
          error && typeof error.message === 'string' ? error.message : '';
        var text = config.failureMessage || '操作失败';
        if (detail) {
          text += '：' + detail;
        }
        if (typeof ui.showError === 'function') {
          ui.showError(errorNode, text);
        } else {
          errorNode.textContent = text;
          errorNode.hidden = false;
        }
        if (confirmButton) {
          confirmButton.focus();
        }
      }

      /**
       * 执行确认后的请求，成功关闭，失败保留弹窗
       */
      async function runConfirmed() {
        if (settled || busy) {
          return;
        }
        if (typeof config.run !== 'function') {
          finish(true);
          return;
        }
        setBusy(true);
        if (typeof ui.clearError === 'function') {
          ui.clearError(errorNode);
        }
        try {
          await config.run();
          setBusy(false);
          finish(true);
        } catch (error) {
          setBusy(false);
          showFailure(error);
        }
      }

      open({
        title: config.title || '确认操作',
        body: body,
        onClose: function () {
          finish(false);
        },
        actions: [
          {
            label: '取消',
            className: 'button--ghost',
            onClick: function () {
              if (busy) {
                return;
              }
              finish(false);
            },
          },
          {
            label: confirmLabel,
            className: config.danger ? 'button--danger' : '',
            onClick: function () {
              void runConfirmed();
            },
          },
        ],
      });
      cancelButton = actionsNode.children[0];
      confirmButton = actionsNode.children[1];
    });
  }

  /**
   * 打开目录选择器
   * @param context 应用上下文
   * @param options 选择选项
   */
  function openDirectoryPicker(context, options) {
    var config = options || {};
    var dialogBody = ui.el('div', 'directory');
    var toolbar = ui.el('div', 'directory__toolbar');
    var upButton = ui.el('button', 'button--ghost button--sm', '上级');
    upButton.type = 'button';
    var pathInput = document.createElement('input');
    pathInput.type = 'text';
    pathInput.className = 'directory__path';
    pathInput.value = config.initialPath || '';
    pathInput.placeholder = '输入绝对路径后回车';
    var goButton = ui.el('button', 'button--ghost button--sm', '前往');
    goButton.type = 'button';
    var hiddenLabel = ui.el('label', 'checkbox-row');
    var hiddenCheckbox = document.createElement('input');
    hiddenCheckbox.type = 'checkbox';
    hiddenCheckbox.className = 'row-checkbox';
    hiddenLabel.appendChild(hiddenCheckbox);
    hiddenLabel.appendChild(document.createTextNode('显示隐藏目录'));
    var refreshButton = ui.el('button', 'button--ghost button--sm', '刷新');
    refreshButton.type = 'button';
    toolbar.appendChild(upButton);
    toolbar.appendChild(pathInput);
    toolbar.appendChild(goButton);
    toolbar.appendChild(hiddenLabel);
    toolbar.appendChild(refreshButton);
    dialogBody.appendChild(toolbar);

    var rootList = ui.el('div', 'directory__roots');
    dialogBody.appendChild(rootList);
    var breadcrumb = ui.el('div', 'directory__breadcrumbs');
    dialogBody.appendChild(breadcrumb);
    var list = ui.el('ul', 'directory__list');
    dialogBody.appendChild(list);
    var errorNode = ui.el('div', 'alert');
    errorNode.hidden = true;
    dialogBody.appendChild(errorNode);
    var retryButton = ui.el('button', 'button--ghost button--sm', '重试');
    retryButton.type = 'button';
    retryButton.hidden = true;
    dialogBody.appendChild(retryButton);
    var statusNode = ui.el('div', 'hint');
    dialogBody.appendChild(statusNode);

    var state = {
      listing: null,
      roots: [],
      busy: false,
      mode: 'unknown',
    };
    var selectButton = null;

    /**
     * 清理错误提示
     */
    function clearError() {
      ui.clearError(errorNode);
    }

    /**
     * 设置加载状态
     * @param busy 是否加载中
     */
    function setBusy(busy) {
      state.busy = busy;
      var locked = busy || state.mode === 'unknown';
      upButton.disabled = locked;
      goButton.disabled = locked;
      refreshButton.disabled = locked;
      pathInput.disabled = locked;
      hiddenCheckbox.disabled = locked;
      if (selectButton) {
        selectButton.disabled = locked || !state.listing || !state.listing.path;
      }
      statusNode.textContent = busy ? '加载中…' : '';
    }

    /**
     * 渲染根目录快捷入口
     */
    function renderRoots() {
      rootList.textContent = '';
      if (state.roots.length === 0) {
        return;
      }
      state.roots.forEach(function (root) {
        var button = ui.el('button', 'button--ghost button--sm', root.name);
        button.type = 'button';
        button.title = root.path;
        button.addEventListener('click', function () {
          load(root.path);
        });
        rootList.appendChild(button);
      });
    }

    /**
     * 渲染面包屑
     */
    function renderBreadcrumbs() {
      breadcrumb.textContent = '';
      if (!state.listing) {
        return;
      }
      state.listing.breadcrumbs.forEach(function (crumb, index) {
        if (index > 0) {
          breadcrumb.appendChild(ui.el('span', 'directory__separator', '/'));
        }
        var button = ui.el('button', 'directory__crumb', crumb.name);
        button.type = 'button';
        button.title = crumb.path;
        button.addEventListener('click', function () {
          load(crumb.path);
        });
        breadcrumb.appendChild(button);
      });
    }

    /**
     * 渲染目录列表
     */
    function renderListing() {
      list.textContent = '';
      if (!state.listing) {
        return;
      }
      pathInput.value = state.listing.path;
      if (state.listing.entries.length === 0) {
        var empty = ui.el('li', 'directory__empty', '此目录下没有子目录');
        list.appendChild(empty);
      }
      state.listing.entries.forEach(function (entry) {
        if (entry.kind === 'file') {
          return;
        }
        var item = ui.el('li', 'directory__item');
        var button = ui.el('button', 'directory__entry', entry.name);
        button.type = 'button';
        button.title = entry.path;
        button.addEventListener('click', function () {
          if (!entry.kind || entry.kind === 'directory') {
            load(entry.path);
          }
        });
        item.appendChild(button);
        if (entry.modifiedAt) {
          item.appendChild(
            ui.el('span', 'directory__time', ui.formatTime(entry.modifiedAt)),
          );
        }
        list.appendChild(item);
      });
      if (state.listing.truncated) {
        statusNode.textContent = '目录项过多，仅显示前 500 项';
      }
      upButton.disabled =
        state.busy ||
        state.mode === 'unknown' ||
        !state.listing.parentPath;
    }

    /**
     * 加载目录
     * @param path 目录路径
     */
    async function load(path) {
      if (state.busy || state.mode === 'unknown') {
        return;
      }
      setBusy(true);
      clearError();
      var query = [];
      if (path) {
        query.push('path=' + encodeURIComponent(path));
      }
      if (hiddenCheckbox.checked) {
        query.push('hidden=1');
      }
      var suffix = query.length > 0 ? '?' + query.join('&') : '';
      try {
        var endpoint =
          state.mode === 'nas'
            ? '/api/nas/browse'
            : '/api/settings/directories';
        var payload = await context.api.request(endpoint + suffix);
        state.listing = payload && payload.listing ? payload.listing : null;
        state.roots =
          payload && Array.isArray(payload.roots) ? payload.roots : [];
        renderRoots();
        renderBreadcrumbs();
        renderListing();
      } catch (error) {
        ui.showError(errorNode, error.message || '读取目录失败');
      } finally {
        setBusy(false);
        if (state.listing) {
          upButton.disabled =
            state.mode === 'unknown' || !state.listing.parentPath;
          statusNode.textContent = state.listing.truncated
            ? '目录项过多，仅显示前 500 项'
            : '';
        }
      }
    }

    upButton.addEventListener('click', function () {
      if (state.listing && state.listing.parentPath) {
        load(state.listing.parentPath);
      }
    });
    goButton.addEventListener('click', function () {
      load(pathInput.value.trim());
    });
    pathInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        load(pathInput.value.trim());
      }
    });
    hiddenCheckbox.addEventListener('change', function () {
      if (state.listing) {
        load(state.listing.path);
      }
    });
    refreshButton.addEventListener('click', function () {
      if (state.listing) {
        load(state.listing.path);
      }
    });

    /**
     * 读取 NAS 状态对应的目录模式
     * @param status 状态响应
     * @returns NAS、文件系统或 null
     */
    function readDirectoryMode(status) {
      if (!status || typeof status !== 'object') {
        return null;
      }
      if (status.mode === 'nas') {
        return 'nas';
      }
      if (typeof status.mode === 'string' && status.mode.trim()) {
        return 'fs';
      }
      return null;
    }

    /**
     * 判断错误是否表示服务未提供 NAS 接口
     * @param error 错误
     * @returns 是否显式非 NAS
     */
    function isExplicitNonNas(error) {
      return Boolean(
        error && error.status === 404 && error.code === 'NOT_FOUND',
      );
    }

    /**
     * 展示模式探测失败信息与重试入口
     * @param error 错误
     */
    function showModeFailure(error) {
      var detail =
        error && typeof error.message === 'string' ? error.message : '';
      var text = '无法确认 NAS 模式，已停止目录浏览';
      if (detail) {
        text += '（' + detail + '）';
      }
      text += '。请重试。';
      ui.showError(errorNode, text);
      retryButton.hidden = false;
      retryButton.disabled = false;
      retryButton.textContent = '重试';
      statusNode.textContent = '';
    }

    /**
     * 应用目录模式并同步界面状态
     * @param mode 目录模式
     */
    function applyDirectoryMode(mode) {
      state.mode = mode;
      hiddenLabel.hidden = mode === 'nas';
      if (mode === 'nas') {
        hiddenCheckbox.checked = false;
      }
      clearError();
      retryButton.hidden = true;
      setBusy(false);
    }

    /**
     * 探测 NAS 模式并加载初始目录
     * 仅显式非 NAS 响应才允许回退到文件系统目录选择
     */
    async function bootstrap() {
      retryButton.disabled = true;
      statusNode.textContent = '正在确认 NAS 模式…';
      try {
        var status = await context.api.request('/api/nas/status');
        var mode = readDirectoryMode(status);
        if (mode) {
          applyDirectoryMode(mode);
        } else if (state.mode === 'unknown') {
          showModeFailure(new Error('服务返回的 NAS 状态无效'));
          return;
        }
      } catch (error) {
        if (state.mode === 'unknown') {
          if (isExplicitNonNas(error)) {
            applyDirectoryMode('fs');
          } else {
            showModeFailure(error);
            return;
          }
        }
      }
      if (state.mode === 'unknown') {
        return;
      }
      clearError();
      retryButton.hidden = true;
      await load(config.initialPath || '');
    }

    retryButton.addEventListener('click', function () {
      if (state.busy) {
        return;
      }
      retryButton.disabled = true;
      retryButton.textContent = '重试中…';
      void bootstrap();
    });

    open({
      title: config.title || '选择下载目录',
      body: dialogBody,
      focus: pathInput,
      actions: [
        {
          label: '取消',
          className: 'button--ghost',
          onClick: close,
        },
        {
          label: '选择此目录',
          className: '',
          onClick: function () {
            if (!state.listing || !state.listing.path || state.busy) {
              return;
            }
            var selected = state.listing.path;
            close();
            if (typeof config.onSelect === 'function') {
              config.onSelect(selected);
            }
          },
        },
      ],
    });

    selectButton = actionsNode.lastChild;
    selectButton.disabled = true;
    void bootstrap();
  }

  global.YunaDialogs = {
    open: open,
    close: close,
    openJson: openJson,
    confirm: confirmAction,
    openDirectoryPicker: openDirectoryPicker,
  };
})(window);
