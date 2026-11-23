// info 浏览器中继扩展身份：稳定的安装标识与本次浏览器运行标识
// info 安装标识用于区分多个浏览器，运行标识用于避免浏览器重启后复用旧标签 id
(function (root) {
  'use strict';

  var INSTANCE_KEY = 'yuna.relay.instanceId';
  var SESSION_KEY = 'yuna.relay.browserSession';

  /** 生成随机标识 */
  function randomId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  }

  /** 读取存储值 */
  function readStorage(area, key) {
    return new Promise(function (resolve) {
      area.get(key, function (items) {
        var value = items && items[key];
        resolve(typeof value === 'string' && value.length > 0 ? value : '');
      });
    });
  }

  /** 写入存储值 */
  function writeStorage(area, key, value) {
    return new Promise(function (resolve) {
      var patch = {};
      patch[key] = value;
      area.set(patch, function () {
        resolve();
      });
    });
  }

  /** 读取或创建稳定安装标识（chrome.storage.local） */
  async function instanceId() {
    var existing = await readStorage(chrome.storage.local, INSTANCE_KEY);
    if (existing) {
      return existing;
    }
    var created = randomId();
    await writeStorage(chrome.storage.local, INSTANCE_KEY, created);
    return created;
  }

  /** 读取或创建本次浏览器运行标识（chrome.storage.session，缺失时回退 local） */
  async function browserSession() {
    var area = chrome.storage.session || chrome.storage.local;
    var existing = await readStorage(area, SESSION_KEY);
    if (existing) {
      return existing;
    }
    var created = randomId();
    await writeStorage(area, SESSION_KEY, created);
    return created;
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.identity = {
    instanceId: instanceId,
    browserSession: browserSession,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
