(function (global) {
  'use strict';

  /** 确认窗口有效期 */
  var CONFIRMATION_TIMEOUT_MS = 120000;

  /** 确认草稿存储键 */
  var STORAGE_KEY = 'confirmationDrafts';

  /**
   * 创建下载确认服务
   * @param {object} options 依赖
   * @returns {object} 确认服务
   */
  function createConfirmationService(options) {
    var api = options.api;
    var handoff = options.handoff;
    var fallbackToBrowser = options.fallbackToBrowser;
    var pending = new Map();
    var writeTail = Promise.resolve();

    /** 持久化待确认草稿 */
    function persist() {
      var storage = api.storage && api.storage.session;
      if (!storage) {
        return Promise.resolve();
      }
      var drafts = [];
      pending.forEach(function (item) {
        drafts.push({
          draft: item.draft,
          nativeDownloadCancelled: item.draft.target.nativeDownloadCancelled,
        });
      });
      writeTail = writeTail
        .then(function () {
          return storage.set({ [STORAGE_KEY]: drafts });
        })
        .catch(function () {});
      return writeTail;
    }

    /** 关闭确认窗口 */
    function closeWindow(windowId) {
      if (typeof windowId !== 'number' || !api.windows) {
        return;
      }
      Promise.resolve(api.windows.remove(windowId)).catch(function () {});
    }

    /**
     * 结算确认请求
     * @param {string} id 草稿标识
     * @param {object} result 结算结果
     */
    function settle(id, result) {
      var item = pending.get(id);
      if (!item) {
        return;
      }
      clearTimeout(item.timer);
      pending.delete(id);
      closeWindow(item.windowId);
      void persist();
      item.resolve(result);
    }

    /** 刷新过期定时器 */
    function armExpiry(item) {
      item.draft.expiresAt = Date.now() + CONFIRMATION_TIMEOUT_MS;
      clearTimeout(item.timer);
      item.timer = setTimeout(function () {
        settle(item.draft.id, { action: 'cancel' });
      }, CONFIRMATION_TIMEOUT_MS);
    }

    /**
     * 请求用户确认
     * @param {object} target 接管目标
     * @returns {Promise<object>} 用户选择
     */
    function request(target) {
      if (!api.windows || !api.runtime.getURL) {
        return Promise.resolve({ action: 'unsupported' });
      }
      var options = handoff.defaultOptions(target);
      var draft = {
        id: crypto.randomUUID(),
        target: target,
        options: options,
        phase: 'editing',
        error: '',
        expiresAt: Date.now() + CONFIRMATION_TIMEOUT_MS,
      };
      return new Promise(function (resolve) {
        var item = {
          draft: draft,
          resolve: resolve,
          windowId: undefined,
          timer: undefined,
        };
        pending.set(draft.id, item);
        armExpiry(item);
        void persist();
        var url =
          api.runtime.getURL('src/confirmation.html') +
          '?id=' +
          encodeURIComponent(draft.id);
        Promise.resolve(
          api.windows.create({
            url: url,
            type: 'popup',
            width: 420,
            height: target.media ? 420 : 720,
          }),
        )
          .then(function (created) {
            item.windowId = created && created.id;
            if (!pending.has(draft.id)) {
              closeWindow(item.windowId);
            }
          })
          .catch(function () {
            settle(draft.id, { action: 'unavailable' });
          });
      });
    }

    /**
     * 处理确认表单决策
     * @param {string} id 草稿标识
     * @param {object} decision 决策
     * @returns {Promise<object>} 处理结果
     */
    async function decide(id, decision) {
      var item = pending.get(id);
      if (!item || !decision || typeof decision.action !== 'string') {
        return { ok: false, reason: 'confirmation-unavailable' };
      }
      if (
        item.draft.phase === 'submitting' ||
        item.draft.phase === 'unknown'
      ) {
        if (decision.action === 'cancel') {
          settle(id, { action: 'cancel' });
          return { ok: true };
        }
        return { ok: false, reason: 'confirmation-busy' };
      }
      if (decision.action === 'cancel') {
        settle(id, { action: 'cancel' });
        return { ok: true };
      }
      if (decision.action === 'browser') {
        if (
          item.draft.target.nativeDownloadCancelled ||
          item.draft.target.origin === 'context-menu'
        ) {
          try {
            await fallbackToBrowser(item.draft.target.url);
          } catch {
            return { ok: false, reason: 'browser-download-failed' };
          }
        }
        settle(id, { action: 'browser' });
        return { ok: true };
      }
      if (decision.action === 'submit') {
        var parsed = normalizeOptions(decision.options);
        if (!parsed) {
          return { ok: false, reason: 'invalid-options' };
        }
        item.draft.options = parsed;
        item.draft.phase = 'submitting';
        item.draft.error = '';
        armExpiry(item);
        void persist();
        try {
          var result = await handoff.submitTarget(
            item.draft.target,
            parsed,
          );
          if (result.kind === 'accepted') {
            settle(id, { action: 'accepted', taskId: result.taskId });
            return { ok: true };
          }
          item.draft.phase =
            result.kind === 'unknown' ? 'unknown' : 'failed';
          item.draft.error =
            result.message || result.reason || '提交失败';
          armExpiry(item);
          void persist();
          return {
            ok: false,
            reason: result.kind,
            message: item.draft.error,
          };
        } catch (error) {
          item.draft.phase = 'unknown';
          item.draft.error =
            error instanceof Error ? error.message : String(error);
          armExpiry(item);
          void persist();
          return {
            ok: false,
            reason: 'unknown',
            message: item.draft.error,
          };
        }
      }
      return { ok: false, reason: 'invalid-decision' };
    }

    /**
     * 归一化表单选项
     * @param {object} raw 原始选项
     * @returns {object|null} 选项
     */
    function normalizeOptions(raw) {
      if (!raw || typeof raw !== 'object') {
        return null;
      }
      var extraHeaders = String(raw.extraHeaders || '');
      if (handoff.parseExtraHeaders(extraHeaders) === null) {
        return null;
      }
      return {
        filename: String(raw.filename || '').slice(0, 255),
        userAgent: String(raw.userAgent || '').slice(0, 8192),
        referer: String(raw.referer || '').slice(0, 8192),
        cookie: String(raw.cookie || '').slice(0, 8192),
        authorization: String(raw.authorization || '').slice(0, 8192),
        extraHeaders: extraHeaders.slice(0, 16384),
        useBrowserCookies: Boolean(raw.useBrowserCookies),
      };
    }

    /**
     * 处理扩展消息
     * @param {object} message 消息
     * @returns {Promise<object>|null} 响应
     */
    function handleMessage(message) {
      if (!message || typeof message.type !== 'string') {
        return null;
      }
      if (message.type === 'confirmation:get') {
        var item = pending.get(String(message.id || ''));
        return Promise.resolve({
          ok: Boolean(item),
          draft: item ? item.draft : null,
        });
      }
      if (message.type === 'confirmation:decide') {
        return decide(
          String(message.id || ''),
          message.decision,
        ).then(function (result) {
          return Object.assign({ draft: getDraft(message.id) }, result);
        });
      }
      if (message.type === 'confirmation:heartbeat') {
        return Promise.resolve({ ok: true });
      }
      return null;
    }

    /** 读取草稿 */
    function getDraft(id) {
      var item = pending.get(String(id || ''));
      return item ? item.draft : null;
    }

    /** 恢复会话草稿 */
    async function restore() {
      var storage = api.storage && api.storage.session;
      if (!storage) {
        return;
      }
      try {
        var stored = await storage.get(STORAGE_KEY);
        var drafts = stored[STORAGE_KEY];
        if (!Array.isArray(drafts)) {
          return;
        }
        drafts.slice(0, 100).forEach(function (value) {
          if (
            !value ||
            !value.draft ||
            !value.draft.id ||
            !value.draft.target ||
            value.draft.expiresAt <= Date.now() ||
            pending.has(value.draft.id)
          ) {
            return;
          }
          var item = {
            draft: value.draft,
            resolve: function () {},
            windowId: undefined,
            timer: undefined,
          };
          pending.set(item.draft.id, item);
          armExpiry(item);
        });
      } catch {
        // 会话存储不可用时不影响新确认
      }
    }

    if (api.windows && api.windows.onRemoved) {
      api.windows.onRemoved.addListener(function (windowId) {
        pending.forEach(function (item, id) {
          if (item.windowId === windowId) {
            settle(id, { action: 'cancel' });
          }
        });
      });
    }

    void restore();

    return {
      request: request,
      handleMessage: handleMessage,
      getDraft: getDraft,
      settle: settle,
    };
  }

  global.YunaInterceptionConfirmation = {
    createConfirmationService: createConfirmationService,
  };
})(globalThis);
