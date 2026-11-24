(function (global) {
  'use strict';

  /** 元数据等待时间 */
  var METADATA_WAIT_MS = 2500;

  /**
   * 创建下载元数据读取器
   * @param {object} api 浏览器扩展 API
   * @returns {object} 读取器
   */
  function createMetadataReader(api) {
    /**
     * 读取单个下载
     * @param {number} id 下载标识
     * @returns {Promise<object|null>} 下载项
     */
    async function find(id) {
      try {
        var items = await api.downloads.search({ id: id });
        return Array.isArray(items) && items.length > 0 ? items[0] : null;
      } catch {
        return null;
      }
    }

    /**
     * 等待下载元数据
     * @param {number} id 下载标识
     * @returns {Promise<object|null>} 下载项
     */
    async function wait(id) {
      var deadline = Date.now() + METADATA_WAIT_MS;
      var latest = null;
      while (Date.now() < deadline) {
        latest = await find(id);
        if (!latest || latest.state !== 'in_progress') {
          return latest;
        }
        if (
          latest.totalBytes > 0 ||
          latest.mime ||
          latest.filename
        ) {
          return latest;
        }
        await new Promise(function (resolve) {
          setTimeout(resolve, 100);
        });
      }
      return latest;
    }

    return { find: find, wait: wait };
  }

  /**
   * 取消并清理浏览器下载
   * @param {object} api 浏览器扩展 API
   * @param {number} id 下载标识
   */
  async function cancelDownload(api, id) {
    await api.downloads.cancel(id);
    try {
      await api.downloads.erase({ id: id });
    } catch {
      // 历史清理失败不能阻止已经完成的软件提交
    }
  }

  /**
   * 注册下载创建接管
   * @param {object} deps 依赖
   */
  function registerFirefoxTakeover(deps) {
    var api = deps.api;
    var event = api.downloads && api.downloads.onCreated;
    if (!event) {
      return false;
    }
    var metadata = createMetadataReader(api);
    var handling = new Set();

    event.addListener(function (item) {
      if (
        !global.YunaTakeover.isEligibleDownload(
          item,
          api.runtime.id,
        ) ||
        global.YunaTakeover.isRestoredDownload(item, deps.bootTime) ||
        deps.isEarlyCancelled(item.url) ||
        (deps.isFallback && deps.isFallback(item.url))
      ) {
        return;
      }
      if (handling.has(item.id)) {
        return;
      }
      handling.add(item.id);
      void (async function () {
        // 给 Chromium 文件名挂起留出注册时间，避免同一 URL 双重处理
        await new Promise(function (resolve) {
          setTimeout(resolve, 300);
        });
        if (deps.isHeld && deps.isHeld(item.url)) {
          return;
        }
        await handle(item, metadata, deps);
      })().finally(function () {
        handling.delete(item.id);
      });
    });
    return true;
  }

  /**
   * 处理浏览器下载
   * @param {object} initial 初始下载项
   * @param {object} metadata 元数据读取器
   * @param {object} deps 依赖
   */
  async function handle(initial, metadata, deps) {
    var api = deps.api;
    var config = await deps.getTakeoverConfig();
    if (!config.enabled) {
      return;
    }
    var current = await deps.readConfig();
    if (!current.token) {
      return;
    }
    var item = await metadata.wait(initial.id);
    if (!item) {
      return;
    }
    var downloadUrl = global.YunaTakeover.pickDownloadUrl(item);
    // info 浏览器已处理过的地址：取消本次重复触发，不重下也不建任务
    if (
      typeof deps.isBrowserHandled === 'function' &&
      (await deps.isBrowserHandled(downloadUrl))
    ) {
      if (item.state === 'in_progress') {
        await cancelDownload(api, item.id);
      }
      if (typeof deps.setBadge === 'function') {
        deps.setBadge('↺');
      }
      return;
    }
    // info 浏览器早已下载完成时直接跳过，完成事件已负责记账
    if (item.state !== 'in_progress') {
      return;
    }
    var target = global.YunaTakeover.normalizeTarget({
      url: downloadUrl,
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
      await deps.confirmation.request(target);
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
    }
    if (
      global.YunaTakeover.decideTakeover(config, target) !== 'motrix'
    ) {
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
      cancelNative: async function () {
        var active = await metadata.find(item.id);
        var latestConfig = await deps.getTakeoverConfig();
        if (
          !active ||
          !latestConfig.enabled ||
          latestConfig.downloadMode === 'confirm' ||
          deps.handoff.isSensitiveTarget(target) ||
          global.YunaTakeover.decideTakeover(
            latestConfig,
            target,
          ) !== 'motrix'
        ) {
          throw new Error('download no longer eligible');
        }
        if (active.state === 'in_progress') {
          await cancelDownload(api, item.id);
        } else {
          throw new Error('download no longer active');
        }
      },
      fallbackToBrowser: function () {
        return api.downloads.download({ url: target.url });
      },
    });
  }

  global.YunaInterceptionFirefox = {
    register: registerFirefoxTakeover,
    cancelDownload: cancelDownload,
  };
})(globalThis);
