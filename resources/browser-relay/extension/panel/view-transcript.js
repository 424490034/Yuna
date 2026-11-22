// info 侧边栏对话与教学视图：渲染消息、工具步骤、录制步骤和教程文本
// info 复用面板控制器提供的时间线数据
(function (root) {
  'use strict';

  /** 创建节点 */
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

  /** 角色文案 */
  function roleLabel(kind) {
    if (kind === 'user') {
      return '你';
    }
    if (kind === 'reply') {
      return '助手';
    }
    return kind === 'notice' ? '提示' : '记录';
  }

  /** 渲染对话记录 */
  function renderTranscript(items) {
    var list = document.getElementById('relay-transcript');
    if (!list) {
      return;
    }
    clear(list);
    if (items.length === 0) {
      list.appendChild(node('li', 'relay-empty', '还没有消息，先添加标签或输入提示词。'));
      return;
    }
    items.forEach(function (item) {
      if (item.kind === 'steps') {
        var group = node('li', 'relay-step-group');
        group.appendChild(node('p', 'relay-step-title', '执行了 ' + item.stepCount + ' 个步骤'));
        var rows = node('ul', 'relay-step-rows');
        item.rows.forEach(function (step) {
          var row = node('li', 'relay-step-row');
          row.appendChild(node('span', 'relay-step-label', step.label));
          if (step.detail) {
            row.appendChild(node('span', 'relay-step-detail', step.detail));
          }
          row.classList.toggle('is-error', step.status === 'error');
          rows.appendChild(row);
        });
        group.appendChild(rows);
        list.appendChild(group);
        return;
      }
      var entry = node('li', 'relay-message relay-message-' + item.kind);
      entry.appendChild(node('span', 'relay-message-role', roleLabel(item.kind)));
      entry.appendChild(node('p', 'relay-message-text', item.text));
      if (item.tone === 'error') {
        entry.classList.add('is-error');
      }
      list.appendChild(entry);
    });
    list.scrollTop = list.scrollHeight;
  }

  /** 渲染教学步骤 */
  function renderTeachSteps(steps, onRemove) {
    var list = document.getElementById('relay-teach-steps');
    if (!list) {
      return;
    }
    clear(list);
    steps.forEach(function (step, index) {
      var item = node('li', 'relay-teach-step');
      item.appendChild(node('span', 'relay-teach-num', String(index + 1)));
      item.appendChild(node('span', 'relay-teach-desc', root.YunaRelay.teach.tutorial.describeStep(step)));
      var remove = node('button', 'relay-teach-remove', '移除');
      remove.type = 'button';
      remove.addEventListener('click', function () {
        onRemove(step.at);
      });
      item.appendChild(remove);
      list.appendChild(item);
    });
  }

  /** 显示教程文本 */
  function renderTutorial(text) {
    var element = document.getElementById('relay-tutorial');
    if (!element) {
      return;
    }
    element.textContent = text;
    element.hidden = text === '';
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.panel = root.YunaRelay.panel || {};
  root.YunaRelay.panel.viewTranscript = {
    renderTranscript: renderTranscript,
    renderTeachSteps: renderTeachSteps,
    renderTutorial: renderTutorial,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
