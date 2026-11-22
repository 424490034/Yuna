// info 浏览器中继扩展侧协议常量与通用工具
// info 扩展与 relay 通过原生消息主机交换 JSON 行；本文件不依赖任何构建工具
(function (root) {
  'use strict';

  /** 原生消息主机名 */
  var NATIVE_HOST = 'com.yuna.browser_relay';
  /** 旧版 WebSocket 中继端口（回退用） */
  var LEGACY_RELAY_PORT = 9224;
  /** side panel 端口名 */
  var PANEL_PORT = 'yuna-panel';
  /** 能力协议版本 */
  var PROTOCOL = {
    panel: 2,
    overlay: 2,
    downloads: 1,
    reload: 1,
    discardedTabs: 1,
    teach: 1,
  };

  /** 侧边栏本地存储键 */
  var PANEL_STORAGE = {
    state: 'yuna.panel.state',
    models: 'yuna.panel.models',
    teachSteps: 'yuna.panel.teachSteps',
  };

  /** 判断是否为普通对象 */
  function isRecord(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  /** 读取错误文案 */
  function errorMessage(error) {
    return error instanceof Error ? error.message : String(error);
  }

  /** 解析一行 JSON，失败返回 null */
  function parseLine(line) {
    if (typeof line !== 'string' || line.length === 0) {
      return null;
    }
    try {
      var value = JSON.parse(line);
      return isRecord(value) ? value : null;
    } catch (error) {
      return null;
    }
  }

  /** 创建分片重组器 */
  function createChunkCollector() {
    var pending = {};
    return {
      /**
       * 追加分片，返回完整行或 null
       * @param {object} frame 分片帧
       * @returns {string|null} 完整行
       */
      push: function (frame) {
        if (!isRecord(frame) || typeof frame.id !== 'number' || typeof frame.index !== 'number') {
          return null;
        }
        var parts = pending[frame.id] || [];
        parts[frame.index] = typeof frame.data === 'string' ? frame.data : '';
        if (frame.last !== true) {
          pending[frame.id] = parts;
          return null;
        }
        delete pending[frame.id];
        return parts.join('');
      },
      /** 清空未完成分片 */
      reset: function () {
        pending = {};
      },
    };
  }

  /** 发送 JSON 行到当前连接 */
  function sendLine(send, message) {
    if (typeof send !== 'function') {
      return false;
    }
    return send(JSON.stringify(message)) !== false;
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.protocol = {
    NATIVE_HOST: NATIVE_HOST,
    LEGACY_RELAY_PORT: LEGACY_RELAY_PORT,
    PANEL_PORT: PANEL_PORT,
    PROTOCOL: PROTOCOL,
    PANEL_STORAGE: PANEL_STORAGE,
    isRecord: isRecord,
    errorMessage: errorMessage,
    parseLine: parseLine,
    createChunkCollector: createChunkCollector,
    sendLine: sendLine,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
