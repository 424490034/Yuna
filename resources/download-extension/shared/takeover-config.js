(function (global) {
  'use strict';

  var STORAGE_KEY = 'takeoverConfig';

  /**
   * 读取接管配置
   * @param {object} api 浏览器扩展 API
   * @param {object} policy 接管策略
   * @returns {Promise<object>} 接管配置
   */
  async function readConfig(api, policy) {
    var stored = await api.storage.local.get([
      STORAGE_KEY,
      'autoIntercept',
      'download',
    ]);
    var raw = stored[STORAGE_KEY];
    if (!raw || typeof raw !== 'object') {
      var download =
        stored.download && typeof stored.download === 'object'
          ? stored.download
          : {};
      raw = {
        autoIntercept:
          stored.autoIntercept === true ||
          download.autoIntercept === true,
      };
    }
    return policy.normalizeConfig(raw);
  }

  /**
   * 保存接管配置
   * @param {object} api 浏览器扩展 API
   * @param {object} config 接管配置
   * @returns {Promise<object>} 已保存配置
   */
  async function saveConfig(api, config) {
    var normalized = global.YunaTakeover.normalizeConfig(config);
    await api.storage.local.set({
      takeoverConfig: normalized,
      autoIntercept: normalized.enabled,
    });
    return normalized;
  }

  global.YunaTakeoverConfig = {
    STORAGE_KEY: STORAGE_KEY,
    read: readConfig,
    save: saveConfig,
  };
})(globalThis);
