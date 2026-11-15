/** 沙箱预置脚本：构建受控全局 yuna，并暴露钩子执行入口 */
export const SANDBOX_BOOTSTRAP_SOURCE = String.raw`
(function () {
  'use strict';
  var rawCall = globalThis.__yunaHostCall;
  try { delete globalThis.__yunaHostCall; } catch (error) { /* 忽略不可删除场景 */ }
  // 移除动态代码入口：EVAL intrinsic 与脚本求值共用开关，只能在此处禁用
  try {
    globalThis.eval = undefined;
    globalThis.Function = undefined;
    var denied = { value: undefined, writable: false, configurable: false };
    Object.defineProperty(Object.getPrototypeOf(function () {}), 'constructor', denied);
    Object.defineProperty(Object.getPrototypeOf(async function () {}), 'constructor', denied);
    Object.defineProperty(Object.getPrototypeOf(function* () {}), 'constructor', denied);
  } catch (error) { /* 尽力禁用动态代码入口 */ }
  var hooks = Object.create(null);
  var commands = Object.create(null);
  function call(operation, payload) {
    var text = rawCall(operation, JSON.stringify(payload === undefined ? {} : payload));
    if (!text) { return undefined; }
    return JSON.parse(text);
  }
  var config = call('config', {}) || {};
  var log = Object.freeze({
    info: function (message) { call('log', { level: 'info', message: String(message) }); },
    warn: function (message) { call('log', { level: 'warn', message: String(message) }); },
    error: function (message) { call('log', { level: 'error', message: String(message) }); }
  });
  var i18n = Object.freeze({
    t: function (key, params) { return call('i18n', { key: String(key), params: params || {} }); }
  });
  var storage = Object.freeze({
    get: function (key) { return call('storage.get', { key: String(key) }); },
    set: function (key, value) { call('storage.set', { key: String(key), value: String(value) }); },
    delete: function (key) { call('storage.delete', { key: String(key) }); },
    getAll: function () { return call('storage.getAll', {}); }
  });
  var metadata = Object.freeze({
    get: function (key) { return call('metadata.get', { key: String(key) }); },
    has: function (key) { return call('metadata.has', { key: String(key) }); },
    getAll: function () { return call('metadata.getAll', {}); },
    set: function (key, value) { call('metadata.set', { key: String(key), value: String(value) }); },
    delete: function (key) { call('metadata.delete', { key: String(key) }); }
  });
  function notify(event) {
    call('notify', { event: event || {} });
  }
  var http = Object.freeze({
    request: function (options) { return call('http', options || {}); }
  });
  var crypto = Object.freeze({
    digest: function (algorithm, data) {
      return call('crypto.digest', { algorithm: String(algorithm), data: String(data) });
    },
    hmac: function (algorithm, key, data) {
      return call('crypto.hmac', { algorithm: String(algorithm), key: String(key), data: String(data) });
    },
    randomBytes: function (length) {
      return call('crypto.randomBytes', { length: Number(length) });
    },
    base64Encode: function (data) {
      return call('crypto.base64Encode', { data: String(data) });
    },
    base64Decode: function (data) {
      return call('crypto.base64Decode', { data: String(data) });
    }
  });
  var fsStorage = Object.freeze({
    read: function (path, options) {
      options = options || {};
      return call('fsStorage.read', { path: String(path), encoding: options.encoding });
    },
    write: function (path, data, options) {
      options = options || {};
      call('fsStorage.write', {
        path: String(path),
        data: String(data),
        overwrite: options.overwrite,
        encoding: options.encoding
      });
    },
    delete: function (path) {
      return call('fsStorage.delete', { path: String(path) });
    },
    rename: function (from, to) {
      call('fsStorage.rename', { from: String(from), to: String(to) });
    },
    exists: function (path) {
      return call('fsStorage.exists', { path: String(path) });
    },
    stat: function (path) {
      return call('fsStorage.stat', { path: String(path) });
    },
    list: function (path) {
      return call('fsStorage.list', path === undefined ? {} : { path: String(path) });
    },
    mkdir: function (path) {
      call('fsStorage.mkdir', { path: String(path) });
    },
    usage: function () {
      return call('fsStorage.usage', {});
    }
  });
  var secret = Object.freeze({
    get: function (key) {
      return call('secret.get', { key: String(key) });
    },
    set: function (key, value) {
      call('secret.set', { key: String(key), value: String(value) });
    },
    delete: function (key) {
      return call('secret.delete', { key: String(key) });
    },
    list: function () {
      return call('secret.list', {});
    }
  });
  var ffmpegInfo = {};
  try { ffmpegInfo = call('ffmpeg.info', {}) || {}; } catch (error) { /* 忽略信息读取失败 */ }
  var ffmpeg = Object.freeze({
    available: Boolean(ffmpegInfo.available),
    version: ffmpegInfo.version,
    probe: function (options) {
      return call('ffmpeg.probe', options || {});
    },
    transcode: function (options) {
      return call('ffmpeg.transcode', options || {});
    },
    extractAudio: function (options) {
      return call('ffmpeg.extractAudio', options || {});
    },
    mergeStreams: function (options) {
      return call('ffmpeg.mergeStreams', options || {});
    },
    generateThumbnail: function (options) {
      return call('ffmpeg.generateThumbnail', options || {});
    },
    status: function (id) {
      return call('ffmpeg.status', { id: String(id) });
    },
    abort: function (id) {
      return call('ffmpeg.abort', { id: String(id) });
    }
  });
  function registerHook(name, handler) {
    if (typeof handler !== 'function') {
      throw new Error('插件钩子必须是函数：' + String(name));
    }
    hooks[String(name)] = handler;
  }
  function registerCommand(id, handler) {
    if (typeof handler !== 'function') {
      throw new Error('插件命令必须是函数：' + String(id));
    }
    commands[String(id)] = handler;
  }
  var yuna = {
    version: '1',
    config: Object.freeze(config),
    log: log,
    i18n: i18n,
    storage: storage,
    metadata: metadata,
    http: http,
    crypto: crypto,
    fsStorage: fsStorage,
    secret: secret,
    ffmpeg: ffmpeg,
    notify: notify,
    hooks: hooks,
    commands: Object.freeze({ register: registerCommand }),
    registerHook: registerHook,
    on: registerHook
  };
  Object.defineProperty(yuna, 'app', {
    enumerable: true,
    get: function () { return call('app', {}); }
  });
  Object.freeze(yuna);
  globalThis.yuna = yuna;
  globalThis.__yunaRun = function (hookName, contextJson) {
    var handler = hooks[hookName];
    if (typeof handler !== 'function') { return null; }
    var result = handler(JSON.parse(contextJson));
    if (result && typeof result.then === 'function') {
      return result.then(function (value) {
        return JSON.stringify(value === undefined ? null : value);
      });
    }
    return JSON.stringify(result === undefined ? null : result);
  };
  globalThis.__yunaRunCommand = function (commandId, payloadJson) {
    var handler = commands[commandId];
    if (typeof handler !== 'function') { return null; }
    var result = handler(JSON.parse(payloadJson));
    if (result && typeof result.then === 'function') {
      return result.then(function (value) {
        return JSON.stringify(value === undefined ? null : value);
      });
    }
    return JSON.stringify(result === undefined ? null : result);
  };
})();
`;
