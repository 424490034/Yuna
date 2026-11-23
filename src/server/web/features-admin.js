(function (global) {
  'use strict';

  var ctx = null;
  var ui = null;
  var elements = null;

  var ROLES = ['operator', 'admin', 'downloader', 'viewer'];

  /**
   * 设置按钮忙碌状态
   * @param button 按钮
   * @param busy 是否忙碌
   */
  function setButtonBusy(button, busy) {
    if (!button) {
      return;
    }
    if (busy) {
      button.dataset.idleText = button.textContent;
      button.disabled = true;
      button.textContent = '处理中';
      return;
    }
    button.disabled = false;
    if (button.dataset.idleText) {
      button.textContent = button.dataset.idleText;
      delete button.dataset.idleText;
    }
  }

  /**
   * 创建管理卡片
   * @param title 标题
   * @param meta 说明
   * @returns 卡片
   */
  function createCard(title, meta) {
    var card = ui.el('div', 'admin-card');
    var body = ui.el('div', 'admin-card__meta');
    body.appendChild(ui.el('strong', '', title));
    body.appendChild(ui.el('div', '', meta));
    card.appendChild(body);
    return { card: card, body: body };
  }

  /**
   * 加载用户
   */
  async function loadUsers() {
    ui.clearError(elements.usersError);
    try {
      var payload = await ctx.api.request('/api/users?limit=200');
      var users = Array.isArray(payload.users) ? payload.users : [];
      elements.users.textContent = '';
      elements.usersEmpty.hidden = users.length > 0;
      users.forEach(function (user) {
        var role = user.roles && user.roles.length ? user.roles[0] : 'viewer';
        var card = createCard(
          user.username,
          (user.displayName || '') +
            ' · ' +
            (user.provider || 'local') +
            (user.disabled ? ' · 已禁用' : ''),
        );
        var actions = ui.el('div', 'admin-card__actions');
        var select = document.createElement('select');
        ROLES.forEach(function (item) {
          var option = document.createElement('option');
          option.value = item;
          option.textContent = item;
          option.selected = item === role;
          select.appendChild(option);
        });
        var save = ui.el('button', 'button--ghost button--sm', '保存角色');
        save.type = 'button';
        save.addEventListener('click', async function () {
          setButtonBusy(save, true);
          try {
            await ctx.api.request(
              '/api/users/' + ctx.api.encodePath(user.id) + '/roles',
              {
                method: 'POST',
                body: JSON.stringify({ roles: [select.value] }),
              },
            );
            ctx.notify('角色已更新');
            await loadUsers();
          } catch (error) {
            ctx.reportError(error, elements.usersError, '更新角色失败');
          } finally {
            setButtonBusy(save, false);
          }
        });
        var toggle = ui.el(
          'button',
          'button--ghost button--sm',
          user.disabled ? '启用' : '禁用',
        );
        toggle.type = 'button';
        toggle.addEventListener('click', async function () {
          setButtonBusy(toggle, true);
          try {
            await ctx.api.request(
              '/api/users/' +
                ctx.api.encodePath(user.id) +
                (user.disabled ? '/enable' : '/disable'),
              { method: 'POST' },
            );
            ctx.notify(user.disabled ? '用户已启用' : '用户已禁用');
            await loadUsers();
          } catch (error) {
            ctx.reportError(error, elements.usersError, '更新用户失败');
          } finally {
            setButtonBusy(toggle, false);
          }
        });
        actions.appendChild(select);
        actions.appendChild(save);
        actions.appendChild(toggle);
        card.card.appendChild(actions);
        elements.users.appendChild(card.card);
      });
    } catch (error) {
      ctx.reportError(error, elements.usersError, '加载用户失败');
    }
  }

  /**
   * 加载会话
   */
  async function loadSessions() {
    ui.clearError(elements.sessionsError);
    try {
      var payload = await ctx.api.request('/api/auth/sessions');
      var sessions = Array.isArray(payload.sessions) ? payload.sessions : [];
      elements.sessions.textContent = '';
      elements.sessionsEmpty.hidden = sessions.length > 0;
      sessions.forEach(function (session) {
        var card = createCard(
          session.username,
          (session.provider || 'session') +
            ' · ' +
            session.ip +
            (session.current ? ' · 当前会话' : ''),
        );
        var actions = ui.el('div', 'admin-card__actions');
        var revoke = ui.el('button', 'button--danger button--sm', '撤销');
        revoke.type = 'button';
        revoke.disabled = Boolean(session.current);
        revoke.addEventListener('click', async function () {
          setButtonBusy(revoke, true);
          try {
            await ctx.api.request(
              '/api/auth/sessions/' + ctx.api.encodePath(session.id),
              { method: 'DELETE' },
            );
            ctx.notify('会话已撤销');
            await loadSessions();
          } catch (error) {
            ctx.reportError(error, elements.sessionsError, '撤销会话失败');
          } finally {
            setButtonBusy(revoke, false);
          }
        });
        actions.appendChild(revoke);
        card.card.appendChild(actions);
        elements.sessions.appendChild(card.card);
      });
    } catch (error) {
      ctx.reportError(error, elements.sessionsError, '加载会话失败');
    }
  }

  /**
   * 加载审计日志
   */
  async function loadAudit() {
    ui.clearError(elements.auditError);
    try {
      var payload = await ctx.api.request('/api/audit?limit=50');
      var entries = Array.isArray(payload.entries) ? payload.entries : [];
      elements.audit.textContent = '';
      elements.auditEmpty.hidden = entries.length > 0;
      entries.forEach(function (entry) {
        var who =
          entry.principal && entry.principal.username
            ? entry.principal.username
            : 'anonymous';
        var card = createCard(
          entry.action + ' · ' + entry.outcome,
          who + ' · ' + (entry.target || '-') + ' · ' + (entry.ip || '-'),
        );
        elements.audit.appendChild(card.card);
      });
    } catch (error) {
      ctx.reportError(error, elements.auditError, '加载审计日志失败');
    }
  }

  /**
   * 刷新管理数据
   * @returns 完成 Promise
   */
  function refresh() {
    return Promise.all([loadUsers(), loadSessions(), loadAudit()]);
  }

  /**
   * 初始化管理页
   * @param context 上下文
   */
  function init(context) {
    ctx = context;
    ui = ctx.ui;
    elements = {
      users: document.getElementById('admin-users'),
      usersEmpty: document.getElementById('admin-users-empty'),
      usersError: document.getElementById('admin-users-error'),
      sessions: document.getElementById('admin-sessions'),
      sessionsEmpty: document.getElementById('admin-sessions-empty'),
      sessionsError: document.getElementById('admin-sessions-error'),
      audit: document.getElementById('admin-audit'),
      auditEmpty: document.getElementById('admin-audit-empty'),
      auditError: document.getElementById('admin-audit-error'),
    };
    document
      .getElementById('admin-users-refresh')
      .addEventListener('click', loadUsers);
    document
      .getElementById('admin-sessions-refresh')
      .addEventListener('click', loadSessions);
    document
      .getElementById('admin-audit-refresh')
      .addEventListener('click', loadAudit);
  }

  global.YunaFeatures = global.YunaFeatures || {};
  global.YunaFeatures.admin = {
    init: init,
    activate: refresh,
    refresh: refresh,
  };
})(window);
