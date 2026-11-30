// info 侧边栏基础视图：状态、会话、模型菜单、标签 chips 与截图
// info 对话与教学视图委托给 view-transcript
(function (root) {
  'use strict';

  /** 读取元素 */
  function byId(id) {
    return document.getElementById(id);
  }

  /** 创建带类名与文本的节点 */
  function node(tag, className, text) {
    var element = document.createElement(tag);
    if (className) {
      element.className = className;
    }
    if (typeof text === 'string') {
      element.textContent = text;
    }
    return element;
  }

  /** 清空节点 */
  function clear(element) {
    while (element.firstChild) {
      element.removeChild(element.firstChild);
    }
  }

  /** 显示错误 */
  function showError(message) {
    var element = byId('relay-error');
    if (!element) {
      return;
    }
    element.textContent = message;
    element.hidden = message.length === 0;
  }

  /** 渲染连接状态 */
  function renderStatus(status) {
    var dot = byId('relay-dot');
    var label = byId('relay-session-meta');
    if (dot) {
      dot.classList.toggle('is-on', Boolean(status && status.connected));
    }
    if (!label) {
      return;
    }
    if (!status) {
      label.textContent = '未知状态';
      return;
    }
    var mode = status.mode === 'native' ? '原生消息' : status.mode === 'legacy' ? '旧版中继' : '未连接';
    var version = status.extensionVersion ? ' · 版本 ' + status.extensionVersion : '';
    // info 浏览器拒绝原生主机端口时把原因直接展示在连接状态行
    var hostError =
      !status.connected && status.hostError ? ' · 主机拒绝：' + status.hostError : '';
    label.textContent =
      (status.connected ? '已连接' : '未连接') + ' · ' + mode + version + hostError;
    if (label.title !== undefined) {
      label.title = status.hostError || '';
    }
  }

  /** 渲染会话下拉 */
  function renderSessions(snapshot) {
    var select = byId('relay-session-select');
    if (!select) {
      return;
    }
    clear(select);
    snapshot.sessions.forEach(function (session) {
      var option = document.createElement('option');
      option.value = session.id;
      option.textContent = session.title + '（' + session.messageCount + '）';
      option.selected = session.id === snapshot.activeId;
      select.appendChild(option);
    });
    var button = byId('relay-model-button');
    if (button) {
      button.textContent = snapshot.modelKey === '' ? '选择模型' : snapshot.modelKey;
    }
  }

  /** 渲染模型菜单 */
  function renderModels(menu, models, modelKey, onPick) {
    var list = menu.querySelector('#relay-model-list');
    if (!list) {
      return;
    }
    clear(list);
    if (models.length === 0) {
      list.appendChild(node('p', 'relay-status', '尚未配置模型目录'));
      return;
    }
    models.forEach(function (model) {
      var button = node('button', 'relay-menu-item');
      button.type = 'button';
      button.textContent = model.name + ' · ' + model.provider;
      button.classList.toggle('is-active', model.key === modelKey);
      button.addEventListener('click', function () {
        onPick(model);
      });
      list.appendChild(button);
    });
  }

  /** 渲染标签 chips */
  function renderChips(chips) {
    var box = byId('relay-chips');
    if (!box) {
      return;
    }
    clear(box);
    chips.forEach(function (chip) {
      box.appendChild(node('span', 'relay-chip', chip.title || chip.url || chip.target));
    });
  }

  /** 渲染标签列表 */
  function renderTabs(tabs, onActivate) {
    var list = byId('relay-tabs');
    if (!list) {
      return;
    }
    clear(list);
    if (!Array.isArray(tabs) || tabs.length === 0) {
      list.appendChild(node('li', 'relay-status', '没有可显示的标签'));
      return;
    }
    tabs.forEach(function (tab) {
      var item = document.createElement('li');
      var button = node('button', 'relay-tab');
      button.type = 'button';
      button.appendChild(node('span', 'relay-tab-title', tab.title || tab.url || '未命名标签'));
      button.appendChild(node('span', 'relay-tab-url', tab.url || ''));
      button.addEventListener('click', function () {
        onActivate(tab);
      });
      item.appendChild(button);
      list.appendChild(item);
    });
  }

  /** 显示截图 */
  function renderCapture(capture) {
    var card = byId('relay-capture-card');
    var image = byId('relay-capture-image');
    var meta = byId('relay-capture-meta');
    if (!card || !image || !capture || !capture.image) {
      return;
    }
    image.src = 'data:' + capture.image.mimeType + ';base64,' + capture.image.data;
    card.hidden = false;
    if (meta) {
      meta.textContent = capture.width + ' x ' + capture.height + ' · ' + (capture.url || '');
    }
  }

  /** 设置按钮忙碌状态 */
  function setBusy(button, busy, label) {
    if (!button) {
      return;
    }
    button.disabled = busy === true;
    if (typeof label === 'string') {
      button.textContent = label;
    }
  }

  /** 渲染对话记录 */
  function renderTranscript(items) {
    root.YunaRelay.panel.viewTranscript.renderTranscript(items);
  }

  /** 渲染教学步骤 */
  function renderTeachSteps(steps, onRemove) {
    root.YunaRelay.panel.viewTranscript.renderTeachSteps(steps, onRemove);
  }

  /** 显示教程文本 */
  function renderTutorial(text) {
    root.YunaRelay.panel.viewTranscript.renderTutorial(text);
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.panel = root.YunaRelay.panel || {};
  root.YunaRelay.panel.view = {
    byId: byId,
    showError: showError,
    renderStatus: renderStatus,
    renderSessions: renderSessions,
    renderModels: renderModels,
    renderChips: renderChips,
    renderTabs: renderTabs,
    renderCapture: renderCapture,
    setBusy: setBusy,
    renderTranscript: renderTranscript,
    renderTeachSteps: renderTeachSteps,
    renderTutorial: renderTutorial,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
