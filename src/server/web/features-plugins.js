(function (global) {
  'use strict';

  var ctx = null;
  var ui = null;
  var elements = null;
  var plugins = [];

  /**
   * 创建插件命令按钮
   * @param plugin 插件
   * @param command 命令
   * @returns 按钮元素
   */
  function buildCommandButton(plugin, command) {
    var name = plugin.manifest.id + '.' + command.id;
    var button = ui.el(
      'button',
      'button--ghost button--sm',
      command.title || command.id,
    );
    button.type = 'button';
    button.dataset.action = 'fill-command';
    button.dataset.command = name;
    button.disabled = !plugin.enabled || command.public === false;
    button.title = command.public === false ? '该命令不开放路由调用' : name;
    return button;
  }

  /**
   * 创建插件卡片
   * @param plugin 插件
   * @returns 卡片元素
   */
  function buildPluginCard(plugin) {
    var manifest = plugin.manifest || {};
    var record = plugin.record || {};
    var card = ui.el('article', 'plugin-card');
    var head = ui.el('div', 'plugin-card__head');
    var titleWrap = ui.el('div', 'plugin-card__title-wrap');
    var titleLine = ui.el('div', 'plugin-card__title-line');
    titleLine.appendChild(ui.el('h3', 'plugin-card__title', manifest.name || manifest.id));
    titleLine.appendChild(ui.badge('v' + (manifest.version || '0.0.0')));
    titleWrap.appendChild(titleLine);
    titleWrap.appendChild(ui.el('p', 'plugin-card__id', manifest.id || ''));
    if (manifest.description) {
      titleWrap.appendChild(
        ui.el('p', 'plugin-card__description', manifest.description),
      );
    }
    head.appendChild(titleWrap);
    head.appendChild(
      ui.badge(
        plugin.enabled ? '已启用' : '已停用',
        plugin.enabled ? 'badge badge--ok' : 'badge',
      ),
    );
    card.appendChild(head);

    var meta = ui.el('div', 'record__meta');
    if (manifest.author) {
      meta.appendChild(ui.el('span', 'record__meta-text', '作者 ' + manifest.author));
    }
    if (record.sourceType) {
      meta.appendChild(
        ui.el('span', 'record__meta-text', '来源 ' + record.sourceType),
      );
    }
    meta.appendChild(
      ui.badge(
        ui.pluginSignatureText(record.signatureStatus),
        record.signatureStatus === 'verified'
          ? 'badge badge--ok'
          : record.signatureStatus === 'missing'
            ? 'badge badge--warn'
            : 'badge badge--error',
      ),
    );
    if (record.updatedAt) {
      meta.appendChild(
        ui.el('span', 'record__meta-text', '更新于 ' + ui.formatTime(record.updatedAt)),
      );
    }
    card.appendChild(meta);

    if (record.lastError) {
      card.appendChild(ui.el('p', 'record__error', record.lastError));
    }

    var commands = Array.isArray(manifest.commands) ? manifest.commands : [];
    if (commands.length > 0) {
      var commandWrap = ui.el('div', 'plugin-card__commands');
      commandWrap.appendChild(ui.el('span', 'hint', '命令'));
      commands.forEach(function (command) {
        commandWrap.appendChild(buildCommandButton(plugin, command));
      });
      card.appendChild(commandWrap);
    }

    var actions = ui.el('div', 'row-actions');
    if (plugin.enabled) {
      actions.appendChild(
        ui.actionButton(
          '停用',
          'button--ghost button--sm',
          'disable',
          '',
          { pluginId: manifest.id || '' },
        ),
      );
    } else {
      actions.appendChild(
        ui.actionButton(
          '启用',
          'button--ghost button--sm',
          'enable',
          '',
          { pluginId: manifest.id || '' },
        ),
      );
    }
    actions.appendChild(
      ui.actionButton('更新', 'button--ghost button--sm', 'update', '', {
        pluginId: manifest.id || '',
      }),
    );
    actions.appendChild(
      ui.actionButton('卸载', 'button--danger button--sm', 'uninstall', '', {
        pluginId: manifest.id || '',
      }),
    );
    card.appendChild(actions);
    return card;
  }

  /**
   * 渲染插件列表
   */
  function renderPlugins() {
    elements.list.textContent = '';
    elements.empty.hidden = plugins.length > 0;
    plugins.forEach(function (plugin) {
      elements.list.appendChild(buildPluginCard(plugin));
    });
  }

  /**
   * 加载插件列表
   * @param options 加载选项
   */
  async function loadPlugins(options) {
    var config = options || {};
    if (!config.silent) {
      ui.clearError(elements.error);
    }
    try {
      var payload = await ctx.api.request('/api/plugins');
      plugins = payload && Array.isArray(payload.plugins) ? payload.plugins : [];
      renderPlugins();
    } catch (error) {
      ctx.reportError(error, elements.error, '加载插件失败');
    }
  }

  /**
   * 渲染诊断信息
   * @param diagnostics 诊断快照
   */
  function renderDiagnostics(diagnostics) {
    elements.diagnostics.textContent = '';
    if (!diagnostics) {
      elements.diagnostics.appendChild(ui.el('p', 'hint', '暂无诊断信息'));
      return;
    }
    var summary = ui.el('div', 'diagnostics__summary');
    summary.appendChild(
      ui.el(
        'p',
        'diagnostics__line',
        '已安装 ' +
          diagnostics.totals.installed +
          ' / 已启用 ' +
          diagnostics.totals.enabled +
          ' / 加载错误 ' +
          diagnostics.totals.loadErrors,
      ),
    );
    summary.appendChild(
      ui.el(
        'p',
        'diagnostics__line',
        '信任根：' +
          diagnostics.trustRoot.status +
          (diagnostics.trustRoot.error
            ? '（' + diagnostics.trustRoot.error + '）'
            : ''),
      ),
    );
    summary.appendChild(
      ui.el(
        'p',
        'diagnostics__line',
        '签名策略：' +
          (diagnostics.signaturePolicy.allowUnsigned ? '允许未签名' : '要求签名') +
          '（来源 ' +
          diagnostics.signaturePolicy.source +
          '）',
      ),
    );
    elements.diagnostics.appendChild(summary);

    (diagnostics.plugins || []).forEach(function (item) {
      var row = ui.el('div', 'diagnostics__item');
      var head = ui.el('div', 'diagnostics__head');
      head.appendChild(ui.el('span', 'diagnostics__name', item.name + ' ' + item.version));
      head.appendChild(
        ui.badge(
          item.integrity === 'ok' ? '完整性正常' : '完整性 ' + item.integrity,
          item.integrity === 'ok' ? 'badge badge--ok' : 'badge badge--error',
        ),
      );
      head.appendChild(
        ui.badge(
          ui.pluginSignatureText(item.signature),
          item.signature === 'verified' ? 'badge badge--ok' : 'badge badge--warn',
        ),
      );
      head.appendChild(
        ui.badge(
          '网络风险 ' + item.hostPermissionRisk,
          item.hostPermissionRisk === 'low' ? 'badge' : 'badge badge--warn',
        ),
      );
      row.appendChild(head);
      if (item.loadError) {
        row.appendChild(ui.el('p', 'record__error', item.loadError));
      }
      if (Array.isArray(item.manifestErrors) && item.manifestErrors.length > 0) {
        row.appendChild(
          ui.el('p', 'record__error', item.manifestErrors.join('；')),
        );
      }
      elements.diagnostics.appendChild(row);
    });
  }

  /**
   * 加载诊断信息
   * @param options 加载选项
   */
  async function loadDiagnostics(options) {
    var config = options || {};
    if (!config.silent) {
      ui.clearError(elements.error);
    }
    elements.diagnosticsRefresh.disabled = true;
    try {
      var payload = await ctx.api.request('/api/plugins/diagnostics');
      renderDiagnostics(payload && payload.diagnostics);
    } catch (error) {
      ctx.reportError(error, elements.error, '加载插件诊断失败');
    } finally {
      elements.diagnosticsRefresh.disabled = false;
    }
  }

  /**
   * 安装插件
   * @param event 表单事件
   */
  async function installPlugin(event) {
    event.preventDefault();
    ui.clearError(elements.error);
    var sourcePath = elements.installPath.value.trim();
    if (!sourcePath) {
      ctx.reportError(
        new Error('请填写插件来源路径'),
        elements.error,
        '请填写插件来源路径',
      );
      return;
    }
    var consent = elements.installConsent.checked;
    elements.installSubmit.disabled = true;
    elements.installSubmit.textContent = '安装中';
    try {
      await ctx.api.request('/api/plugins/install', {
        method: 'POST',
        body: JSON.stringify({
          sourcePath: sourcePath,
          requireConsent: consent,
          confirm: consent,
        }),
      });
      elements.installPath.value = '';
      ctx.notify('插件已安装');
      await loadPlugins({ silent: true });
    } catch (error) {
      ctx.reportError(error, elements.error, '安装插件失败');
    } finally {
      elements.installSubmit.disabled = false;
      elements.installSubmit.textContent = '安装插件';
    }
  }

  /**
   * 执行插件命令
   * @param event 表单事件
   */
  async function executeCommand(event) {
    event.preventDefault();
    ui.clearError(elements.error);
    var name = elements.commandName.value.trim();
    if (!name) {
      ctx.reportError(
        new Error('请填写命令名称'),
        elements.error,
        '请填写命令名称',
      );
      return;
    }
    var rawArgs = elements.commandArgs.value.trim();
    var args;
    if (rawArgs) {
      try {
        args = JSON.parse(rawArgs);
      } catch (_error) {
        ctx.reportError(
          new Error('命令参数必须是合法 JSON'),
          elements.error,
          '命令参数必须是合法 JSON',
        );
        return;
      }
    }
    elements.commandSubmit.disabled = true;
    elements.commandSubmit.textContent = '执行中';
    try {
      var payload = await ctx.api.request('/api/plugins/commands/execute', {
        method: 'POST',
        body: JSON.stringify({ name: name, args: args }),
      });
      elements.commandResult.textContent = JSON.stringify(payload, null, 2);
      elements.commandResult.hidden = false;
    } catch (error) {
      ctx.reportError(error, elements.error, '执行插件命令失败');
    } finally {
      elements.commandSubmit.disabled = false;
      elements.commandSubmit.textContent = '执行命令';
    }
  }

  /**
   * 执行插件生命周期操作
   * @param action 操作
   * @param pluginId 插件标识
   * @param trigger 触发按钮
   */
  async function runPluginAction(action, pluginId, trigger) {
    ui.clearError(elements.error);
    if (!pluginId) {
      return;
    }
    if (action === 'uninstall') {
      var confirmed = await ctx.dialogs.confirm(
        '将卸载插件 ' + pluginId + '，是否继续？',
        { confirmLabel: '卸载插件', danger: true },
      );
      if (!confirmed) {
        return;
      }
    }
    var idleText = trigger.textContent;
    trigger.disabled = true;
    trigger.textContent = '处理中';
    try {
      if (action === 'enable') {
        await ctx.api.request(
          '/api/plugins/' + encodeURIComponent(pluginId) + '/enable',
          { method: 'POST' },
        );
        ctx.notify('插件已启用');
      } else if (action === 'disable') {
        await ctx.api.request(
          '/api/plugins/' + encodeURIComponent(pluginId) + '/disable',
          { method: 'POST' },
        );
        ctx.notify('插件已停用');
      } else if (action === 'uninstall') {
        await ctx.api.request('/api/plugins/' + encodeURIComponent(pluginId), {
          method: 'DELETE',
        });
        ctx.notify('插件已卸载');
      }
      await loadPlugins({ silent: true });
    } catch (error) {
      ctx.reportError(error, elements.error, '插件操作失败');
    } finally {
      trigger.disabled = false;
      trigger.textContent = idleText;
    }
  }

  /**
   * 设置更新对话框控件忙碌状态
   * @param config 对话框配置
   * @param busy 是否忙碌
   */
  function setUpdateDialogBusy(config, busy) {
    if (config.submitButton) {
      config.submitButton.disabled = busy;
      config.submitButton.textContent = busy ? '更新中' : '更新';
    }
    if (config.cancelButton) {
      config.cancelButton.disabled = busy;
    }
    if (config.pathInput) {
      config.pathInput.disabled = busy;
    }
    if (config.consentInput) {
      config.consentInput.disabled = busy;
    }
  }

  /**
   * 提交插件更新
   * @param config 更新配置
   */
  async function submitPluginUpdate(config) {
    if (!config.sourcePath) {
      ui.showError(config.errorNode, '请填写新插件来源路径');
      return;
    }
    ui.clearError(config.errorNode);
    setUpdateDialogBusy(config, true);
    try {
      await ctx.api.request(
        '/api/plugins/' +
          encodeURIComponent(config.pluginId) +
          '/update',
        {
          method: 'POST',
          body: JSON.stringify({
            sourcePath: config.sourcePath,
            requireConsent: config.consent,
            confirm: config.consent,
          }),
        },
      );
      ctx.dialogs.close();
      ctx.notify('插件已更新');
      await Promise.all([
        loadPlugins({ silent: true }),
        loadDiagnostics({ silent: true }),
      ]);
    } catch (error) {
      ctx.reportError(error, config.errorNode, '更新插件失败');
    } finally {
      setUpdateDialogBusy(config, false);
    }
  }

  /**
   * 打开插件更新对话框
   * @param pluginId 插件标识
   */
  function openPluginUpdateDialog(pluginId) {
    if (!pluginId) {
      return;
    }
    ui.clearError(elements.error);
    var body = ui.el('div', 'form');
    body.appendChild(
      ui.el('p', 'hint', '更新会替换当前插件包，插件配置与日志会保留。'),
    );

    var pathField = ui.el('div', 'field');
    var pathLabel = ui.el('label', '', '新插件来源路径');
    pathLabel.htmlFor = 'plugin-update-source';
    var pathInput = document.createElement('input');
    pathInput.type = 'text';
    pathInput.id = 'plugin-update-source';
    pathInput.placeholder = '目录、zip 或 yunaext 的绝对路径';
    pathField.appendChild(pathLabel);
    pathField.appendChild(pathInput);
    body.appendChild(pathField);

    var consentField = ui.el('div', 'field');
    var consentLabel = ui.el('label', 'checkbox-row');
    consentLabel.htmlFor = 'plugin-update-consent';
    var consentInput = document.createElement('input');
    consentInput.type = 'checkbox';
    consentInput.id = 'plugin-update-consent';
    consentInput.className = 'row-checkbox';
    consentLabel.appendChild(consentInput);
    consentLabel.appendChild(
      document.createTextNode('新包新增权限时确认后继续'),
    );
    consentField.appendChild(consentLabel);
    body.appendChild(consentField);

    var errorNode = ui.el('div', 'alert');
    errorNode.hidden = true;
    body.appendChild(errorNode);

    var submitButton = null;
    var cancelButton = null;
    ctx.dialogs.open({
      title: '更新插件 ' + pluginId,
      body: body,
      focus: pathInput,
      actions: [
        {
          label: '取消',
          className: 'button--ghost',
          onClick: ctx.dialogs.close,
        },
        {
          label: '更新',
          className: '',
          onClick: function () {
            submitPluginUpdate({
              pluginId: pluginId,
              sourcePath: pathInput.value.trim(),
              consent: consentInput.checked,
              pathInput: pathInput,
              consentInput: consentInput,
              errorNode: errorNode,
              submitButton: submitButton,
              cancelButton: cancelButton,
            });
          },
        },
      ],
    });

    var buttons = document.querySelectorAll('#modal-actions button');
    if (buttons.length >= 2) {
      cancelButton = buttons[0];
      submitButton = buttons[buttons.length - 1];
    }
  }

  /**
   * 初始化插件功能
   * @param context 应用上下文
   */
  function init(context) {
    ctx = context;
    ui = context.ui;
    elements = {
      refresh: document.getElementById('plugins-refresh'),
      list: document.getElementById('plugins-list'),
      empty: document.getElementById('plugins-empty'),
      error: document.getElementById('plugins-error'),
      installPath: document.getElementById('plugin-install-path'),
      installConsent: document.getElementById('plugin-install-consent'),
      installSubmit: document.getElementById('plugin-install-submit'),
      diagnosticsRefresh: document.getElementById('plugin-diagnostics-refresh'),
      diagnostics: document.getElementById('plugin-diagnostics'),
      commandName: document.getElementById('plugin-command-name'),
      commandArgs: document.getElementById('plugin-command-args'),
      commandSubmit: document.getElementById('plugin-command-submit'),
      commandResult: document.getElementById('plugin-command-result'),
    };
    document
      .getElementById('plugin-install-form')
      .addEventListener('submit', installPlugin);
    document
      .getElementById('plugin-command-form')
      .addEventListener('submit', executeCommand);
    elements.refresh.addEventListener('click', function () {
      loadPlugins();
    });
    elements.diagnosticsRefresh.addEventListener('click', function () {
      loadDiagnostics();
    });
    elements.list.addEventListener('click', function (event) {
      var button = event.target.closest('button[data-action]');
      if (!button) {
        return;
      }
      if (button.dataset.action === 'fill-command') {
        elements.commandName.value = button.dataset.command || '';
        elements.commandArgs.focus();
        ctx.notify('命令已填入，可补充 JSON 参数后执行');
        return;
      }
      if (button.dataset.action === 'update') {
        openPluginUpdateDialog(button.dataset.pluginId);
        return;
      }
      runPluginAction(
        button.dataset.action,
        button.dataset.pluginId,
        button,
      );
    });
  }

  global.YunaFeatures = global.YunaFeatures || {};
  global.YunaFeatures.plugins = {
    init: init,
    activate: function () {
      return Promise.all([loadPlugins(), loadDiagnostics()]);
    },
    refresh: function () {
      return loadPlugins({ silent: true });
    },
  };
})(window);
