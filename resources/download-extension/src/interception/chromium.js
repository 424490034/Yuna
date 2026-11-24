(function (global) {
  'use strict';

  /** 挂起上限，低于 Chromium 的 15 秒 */
  var HOLD_DEADLINE_MS = 12000;

  /**
   * 注册 Chromium 文件名挂起接管
   * @param {object} deps 依赖
   * @returns {boolean} 是否已注册
   */
  function registerChromiumTakeover(deps) {
    var api = deps.api;
    var event =
      api.downloads && api.downloads.onDeterminingFilename;
    if (!event) {
      return false;
    }
    var held = new Map();

    /** 标记 URL 已由文件名挂起处理 */
    function markHeld(url) {
      held.set(url, Date.now() + 12000);
    }

    /** 判断 URL 是否正在挂起处理 */
    function isHeld(url) {
      var expiresAt = held.get(url);
      if (!expiresAt) {
        return false;
      }
      if (expiresAt <= Date.now()) {
        held.delete(url);
        return false;
      }
      return true;
    }

    event.addListener(function (item, suggest) {
      if (
        !global.YunaTakeover.isEligibleDownload(
          item,
          api.runtime.id,
        )
      ) {
        return undefined;
      }
      markHeld(global.YunaTakeover.pickDownloadUrl(item));
      var hold = global.YunaInterceptionHold.createHold(
        {
          suggest: function () {
            suggest();
          },
          cancel: function () {
            return api.downloads.cancel(item.id);
          },
          erase: function () {
            return api.downloads.erase({ id: item.id });
          },
        },
        HOLD_DEADLINE_MS,
      );
      void handleHeld(item, hold, deps).finally(function () {
        hold.dispose();
        hold.release();
      });
      return true;
    });
    return { isHeld: isHeld };
  }

  /**
   * 处理已挂起的下载
   * @param {object} item 下载项
   * @param {object} hold 挂起控制器
   * @param {object} deps 依赖
   */
  async function handleHeld(item, hold, deps) {
    var api = deps.api;
    var config = await deps.getTakeoverConfig();
    var current = await deps.readConfig();
    if (!config.enabled) {
      return;
    }
    if (!current.token) {
      return;
    }
    var target = global.YunaTakeover.normalizeTarget({
      url: global.YunaTakeover.pickDownloadUrl(item),
      referrer: item.referrer,
      suggestedFilename: item.filename,
      mime: item.mime,
      sizeBytes:
        typeof item.totalBytes === 'number' && item.totalBytes > 0
          ? item.totalBytes
          : null,
      origin: 'auto',
    });

    if (config.downloadMode === 'confirm') {
      // 确认模式先保持原生下载挂起，避免用户选择下载中心时浏览器同时下载造成双下载
      hold.dispose();
      var confirmation = await deps.confirmation.request(target);
      var action = confirmation && confirmation.action;
      if (
        action === 'browser' ||
        action === 'unsupported' ||
        action === 'unavailable'
      ) {
        hold.release();
        return;
      }
      try {
        await hold.cancelNative();
      } catch {
        hold.release();
      }
      return;
    }
    if (deps.handoff.isSensitiveTarget(target)) {
      return;
    }
    var probeResult = null;
    if (target.sizeBytes === null) {
      probeResult = await global.YunaTakeoverProbe.probeTarget(
        target.url,
        3000,
      );
      target.sizeBytes = probeResult.sizeBytes;
      // 探测到的内容类型用于判定未知大小目标是否为文件
      if (!target.mime && probeResult.contentType) {
        target.mime = probeResult.contentType;
      }
    }
    var decision = global.YunaTakeover.decideTakeover(config, target);
    if (decision !== 'motrix') {
      return;
    }
    if (!probeResult) {
      probeResult = await global.YunaTakeoverProbe.probeTarget(
        target.url,
        3000,
      );
    }
    if (
      !global.YunaTakeoverProbe.isFaithfulReplay({
        itemMime: item.mime || '',
        suggestedFilename: target.suggestedFilename,
        probedContentType: probeResult.contentType,
      })
    ) {
      return;
    }

    await deps.handoff.runAutomatic(target, {
      cancelNative: hold.cancelNative,
      fallbackToBrowser: function () {
        return api.downloads.download({ url: target.url });
      },
    });
  }

  global.YunaInterceptionChromium = {
    register: registerChromiumTakeover,
  };
})(globalThis);
