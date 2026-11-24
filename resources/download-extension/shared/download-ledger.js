(function (global) {
  'use strict';

  /** 台账存储键（与下载配置、接管配置隔离） */
  var STORAGE_KEY = 'browserHandledDownloads';

  /** 台账有效期，覆盖跨天重启后的重复触发 */
  var HANDLED_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  /** 台账条目上限，避免无限增长 */
  var HANDLED_LIMIT = 500;

  /**
   * 归一化下载地址：去掉 hash，保留查询参数
   * 同一资源的多次触发在重启后仍会得到相同键
   * @param {string} url 原始地址
   * @returns {string} 归一化键
   */
  function normalizeKey(url) {
    var text = String(url || '').trim();
    if (!text) {
      return '';
    }
    try {
      var parsed = new URL(text);
      parsed.hash = '';
      return parsed.toString();
    } catch {
      return text;
    }
  }

  /**
   * 创建浏览器下载台账
   * 记录已由浏览器完成或明确回退浏览器的地址，供重启后跳过重复接管
   * @param {object} api 浏览器扩展 API
   * @param {object} [options] 覆盖项
   * @returns {object} 台账操作
   */
  function createLedger(api, options) {
    var ttlMs =
      options && typeof options.ttlMs === 'number'
        ? options.ttlMs
        : HANDLED_TTL_MS;
    var limit =
      options && typeof options.limit === 'number'
        ? options.limit
        : HANDLED_LIMIT;
    var entries = null;
    var writeTail = Promise.resolve();

    /**
     * 清理过期条目
     * @param {Map<string, number>} map 台账
     * @returns {boolean} 是否有删除
     */
    function prune(map) {
      var now = Date.now();
      var changed = false;
      map.forEach(function (expiresAt, key) {
        if (expiresAt <= now) {
          map.delete(key);
          changed = true;
        }
      });
      if (map.size <= limit) {
        return changed;
      }
      var overflow = map.size - limit;
      map.forEach(function (_expiresAt, key) {
        if (overflow > 0) {
          map.delete(key);
          overflow -= 1;
          changed = true;
        }
      });
      return changed;
    }

    /**
     * 读取台账（懒加载）
     * @returns {Promise<Map<string, number>>} 台账
     */
    async function load() {
      if (entries) {
        return entries;
      }
      var stored = {};
      try {
        var raw = await api.storage.local.get(STORAGE_KEY);
        var value = raw ? raw[STORAGE_KEY] : null;
        if (value && typeof value === 'object' && !Array.isArray(value)) {
          stored = value;
        }
      } catch {
        stored = {};
      }
      var map = new Map();
      Object.keys(stored).forEach(function (key) {
        var expiresAt = Number(stored[key]);
        if (key && Number.isFinite(expiresAt)) {
          map.set(key, expiresAt);
        }
      });
      prune(map);
      entries = map;
      return map;
    }

    /**
     * 持久化台账
     * @param {Map<string, number>} map 台账
     * @returns {Promise<void>} 写入完成
     */
    function persist(map) {
      var payload = {};
      map.forEach(function (expiresAt, key) {
        payload[key] = expiresAt;
      });
      writeTail = writeTail
        .then(function () {
          return api.storage.local.set({ [STORAGE_KEY]: payload });
        })
        .catch(function () {});
      return writeTail;
    }

    /**
     * 记录地址已由浏览器处理
     * @param {string} url 下载地址
     * @returns {Promise<void>} 写入完成
     */
    async function mark(url) {
      var key = normalizeKey(url);
      if (!key) {
        return;
      }
      var map = await load();
      map.set(key, Date.now() + ttlMs);
      prune(map);
      await persist(map);
    }

    /**
     * 判断地址是否已由浏览器处理
     * @param {string} url 下载地址
     * @returns {Promise<boolean>} 是否已处理
     */
    async function isMarked(url) {
      var key = normalizeKey(url);
      if (!key) {
        return false;
      }
      var map = await load();
      var expiresAt = map.get(key);
      if (!expiresAt) {
        return false;
      }
      if (expiresAt <= Date.now()) {
        map.delete(key);
        await persist(map);
        return false;
      }
      return true;
    }

    return {
      normalizeKey: normalizeKey,
      mark: mark,
      isMarked: isMarked,
    };
  }

  global.YunaDownloadLedger = {
    STORAGE_KEY: STORAGE_KEY,
    normalizeKey: normalizeKey,
    createLedger: createLedger,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = global.YunaDownloadLedger;
  }
})(globalThis);
