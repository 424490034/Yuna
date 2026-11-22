(function (global) {
  'use strict';

  /**
   * 读取分片列表
   * @param context 应用上下文
   * @param task 媒体任务
   * @param trigger 触发按钮
   * @param errorNode 错误容器
   * @param onDone 完成回调
   */
  function open(context, task, trigger, errorNode, onDone) {
    var idleText = trigger.textContent;
    trigger.disabled = true;
    trigger.textContent = '加载中...';
    context.api
      .request('/api/media/' + encodeURIComponent(task.id) + '/segments')
      .then(function (payload) {
        trigger.disabled = false;
        trigger.textContent = idleText;
        showDialog(
          context,
          task,
          payload && Array.isArray(payload.segments) ? payload.segments : [],
          errorNode,
          onDone,
        );
      })
      .catch(function (error) {
        trigger.disabled = false;
        trigger.textContent = idleText;
        context.reportError(error, errorNode, '加载可选分片失败');
      });
  }

  /**
   * 打开手动合并弹窗
   * @param context 应用上下文
   * @param task 媒体任务
   * @param segments 可选分片
   * @param errorNode 错误容器
   * @param onDone 完成回调
   */
  function showDialog(context, task, segments, errorNode, onDone) {
    var ui = context.ui;
    var selected = [];
    var errorBox = ui.el('div', 'media-merge__error');
    errorBox.hidden = true;
    var available = ui.el('div', 'media-merge__list');
    var order = ui.el('div', 'media-merge__list');
    var filename = ui.el('input', 'media-merge__input');
    filename.type = 'text';
    filename.placeholder = '留空则使用默认名称';

    /**
     * 显示错误
     * @param message 错误信息
     */
    function showError(message) {
      errorBox.textContent = message;
      errorBox.hidden = false;
    }

    /**
     * 渲染可选分片
     */
    function renderAvailable() {
      available.textContent = '';
      if (segments.length === 0) {
        available.appendChild(
          ui.el('div', 'media-merge__empty', '任务目录中没有可合并的分片'),
        );
        return;
      }
      segments.forEach(function (segment) {
        var row = ui.el('label', 'media-merge__row');
        var check = document.createElement('input');
        check.type = 'checkbox';
        check.checked = selected.indexOf(segment.name) >= 0;
        check.addEventListener('change', function () {
          toggle(segment.name);
        });
        row.appendChild(check);
        row.appendChild(ui.el('span', 'media-merge__name', segment.name));
        row.appendChild(
          ui.el('span', 'media-merge__meta', ui.formatBytes(segment.size)),
        );
        available.appendChild(row);
      });
    }

    /**
     * 渲染合并顺序
     */
    function renderOrder() {
      order.textContent = '';
      if (selected.length === 0) {
        order.appendChild(
          ui.el('div', 'media-merge__empty', '请选择需要合并的分片'),
        );
        return;
      }
      selected.forEach(function (name, index) {
        var row = ui.el('div', 'media-merge__row');
        row.appendChild(
          ui.el('span', 'media-merge__index', String(index + 1)),
        );
        row.appendChild(ui.el('span', 'media-merge__name', name));
        var actions = ui.el('span', 'media-merge__actions');
        var up = ui.el('button', 'button--ghost button--sm', '上移');
        up.type = 'button';
        up.disabled = index === 0;
        up.addEventListener('click', function () {
          move(name, -1);
        });
        var down = ui.el('button', 'button--ghost button--sm', '下移');
        down.type = 'button';
        down.disabled = index === selected.length - 1;
        down.addEventListener('click', function () {
          move(name, 1);
        });
        actions.appendChild(up);
        actions.appendChild(down);
        row.appendChild(actions);
        order.appendChild(row);
      });
    }

    /**
     * 切换分片选择
     * @param name 分片名称
     */
    function toggle(name) {
      var index = selected.indexOf(name);
      if (index >= 0) {
        selected.splice(index, 1);
      } else {
        selected.push(name);
      }
      errorBox.hidden = true;
      renderAvailable();
      renderOrder();
    }

    /**
     * 调整分片顺序
     * @param name 分片名称
     * @param offset 偏移
     */
    function move(name, offset) {
      var index = selected.indexOf(name);
      var target = index + offset;
      if (index < 0 || target < 0 || target >= selected.length) {
        return;
      }
      selected[index] = selected[target];
      selected[target] = name;
      renderAvailable();
      renderOrder();
    }

    /**
     * 提交合并
     */
    function submit() {
      if (selected.length === 0) {
        showError('请选择需要合并的分片');
        return;
      }
      var buttons = document.querySelectorAll('#modal-actions button');
      var button = buttons[buttons.length - 1];
      var idleText = button.textContent;
      button.disabled = true;
      button.textContent = '合并中...';
      var body = { segments: selected };
      if (filename.value.trim()) {
        body.filename = filename.value.trim();
      }
      context.api
        .request('/api/media/' + encodeURIComponent(task.id) + '/merge', {
          method: 'POST',
          body: JSON.stringify(body),
        })
        .then(function () {
          context.dialogs.close();
          context.notify('手动合并完成');
          if (onDone) {
            onDone();
          }
        })
        .catch(function (error) {
          button.disabled = false;
          button.textContent = idleText;
          showError((error && error.message) || '手动合并失败');
        });
    }

    var columns = ui.el('div', 'media-merge__columns');
    var left = ui.el('div', 'media-merge__section');
    left.appendChild(ui.el('div', 'media-merge__title', '分片文件'));
    left.appendChild(available);
    var right = ui.el('div', 'media-merge__section');
    right.appendChild(ui.el('div', 'media-merge__title', '合并顺序'));
    right.appendChild(order);
    columns.appendChild(left);
    columns.appendChild(right);

    var body = ui.el('div', 'media-merge');
    body.appendChild(columns);
    var field = ui.el('label', 'media-merge__field');
    field.appendChild(ui.el('span', 'media-merge__title', '输出文件名'));
    field.appendChild(filename);
    field.appendChild(
      ui.el(
        'span',
        'media-merge__hint',
        '目标文件已存在时会自动使用带序号的新名称。',
      ),
    );
    body.appendChild(field);
    body.appendChild(errorBox);

    renderAvailable();
    renderOrder();
    context.dialogs.open({
      title: '手动合并媒体分片',
      body: body,
      actions: [
        {
          label: '取消',
          className: 'button--ghost',
          onClick: function () {
            context.dialogs.close();
          },
        },
        {
          label: '开始合并',
          className: '',
          onClick: submit,
        },
      ],
    });
  }

  global.YunaMediaMerge = { open: open };
})(window);
