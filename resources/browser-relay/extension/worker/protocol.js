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
    pastSessions: 1,
  };

  /** 历史会话与恢复协议版本 */
  var SESSION_PROTOCOL = {
    pastSessions: 1,
    resume: 1,
  };

  /** 历史会话默认有效期：七天 */
  var SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

  /** 侧边栏本地存储键 */
  var PANEL_STORAGE = {
    state: 'yuna.panel.state',
    models: 'yuna.panel.models',
    teachSteps: 'yuna.panel.teachSteps',
    settings: 'yuna.panel.settings',
    suggestions: 'yuna.panel.suggestions',
    // info 快捷指令键需与 worker/schedules.js 的 SHORTCUTS_KEY 保持一致，后台据此调度
    shortcuts: 'yuna.shortcuts',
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

  /** 判断非空字符串 */
  function isNonEmptyString(value) {
    return typeof value === 'string' && value.length > 0;
  }

  /** 判断版本号是否达到最低要求 */
  function supportsVersion(value, minimum) {
    return typeof value === 'number' && Number.isInteger(value) && value >= minimum;
  }

  /** 规范化单个历史会话，畸形返回 null */
  function normalizePastSession(value) {
    if (!isRecord(value)) {
      return null;
    }
    if (
      !isNonEmptyString(value.path) ||
      !isNonEmptyString(value.id) ||
      !isNonEmptyString(value.cwd) ||
      (value.title !== null && typeof value.title !== 'string') ||
      typeof value.prompt !== 'string' ||
      typeof value.modified !== 'number' ||
      !Number.isFinite(value.modified)
    ) {
      return null;
    }
    return {
      path: value.path,
      id: value.id,
      cwd: value.cwd,
      title: value.title,
      prompt: value.prompt,
      modified: value.modified,
    };
  }

  /** 规范化历史会话列表：丢弃畸形项并按 path 去重保留最新 */
  function normalizePastSessions(value) {
    if (!Array.isArray(value)) {
      return [];
    }
    var byPath = new Map();
    value.forEach(function (item) {
      var normalized = normalizePastSession(item);
      if (!normalized) {
        return;
      }
      var existing = byPath.get(normalized.path);
      if (!existing || normalized.modified > existing.modified) {
        byPath.set(normalized.path, normalized);
      }
    });
    var list = [];
    byPath.forEach(function (item) {
      list.push(item);
    });
    list.sort(function (left, right) {
      return right.modified - left.modified;
    });
    return list;
  }

  /** 按目录过滤历史会话并去重 */
  function listPastSessions(value, cwds) {
    if (!Array.isArray(cwds)) {
      return [];
    }
    var wanted = new Set(cwds.filter(isNonEmptyString));
    if (wanted.size === 0) {
      return [];
    }
    return normalizePastSessions(value).filter(function (session) {
      return wanted.has(session.cwd);
    });
  }

  /** 解析历史会话 JSON 行；不是 JSON 数组时返回 null */
  function parsePastSessionsLine(line) {
    if (!isNonEmptyString(line)) {
      return null;
    }
    var parsed;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      return null;
    }
    if (!Array.isArray(parsed)) {
      return null;
    }
    return normalizePastSessions(parsed);
  }

  /** 选择可恢复的历史会话；未知或过期时返回降级原因 */
  function selectResumeSession(sessions, resumeId, options) {
    var settings = options && typeof options === 'object' ? options : {};
    if (!isNonEmptyString(resumeId)) {
      return { ok: false, fallback: 'unknown-session' };
    }
    var now = typeof settings.now === 'number' ? settings.now : Date.now();
    var maxAgeMs =
      typeof settings.maxAgeMs === 'number' ? settings.maxAgeMs : SESSION_MAX_AGE_MS;
    var selected = null;
    normalizePastSessions(sessions).some(function (session) {
      if (session.id === resumeId || session.path === resumeId) {
        selected = session;
        return true;
      }
      return false;
    });
    if (!selected) {
      return { ok: false, fallback: 'unknown-session' };
    }
    if (now - selected.modified > maxAgeMs) {
      return { ok: false, fallback: 'expired-session' };
    }
    return { ok: true, session: selected };
  }

  /** 构造 open 消息；resume 无效时丢弃并回退为新建会话 */
  function buildOpenMessage(input) {
    var settings = input && typeof input === 'object' ? input : {};
    var message = {
      t: 'open',
      cwd: typeof settings.cwd === 'string' ? settings.cwd : '',
      extensionId: typeof settings.extensionId === 'string' ? settings.extensionId : '',
    };
    if (!isNonEmptyString(settings.resume)) {
      return { message: message };
    }
    // info 未提供历史列表时信任调用方，保持旧链路可直接携带 resume
    if (!Array.isArray(settings.sessions)) {
      message.resume = settings.resume;
      return { message: message };
    }
    var selection = selectResumeSession(settings.sessions, settings.resume, settings);
    if (!selection.ok) {
      return { message: message, fallback: selection.fallback };
    }
    message.resume = selection.session.path;
    return { message: message };
  }

  /** 协商历史会话与恢复能力；旧 relay 缺字段时返回 false */
  function negotiateSessionCapabilities(hello) {
    var record = isRecord(hello) ? hello : {};
    return {
      pastSessions: supportsVersion(record.pastSessionsProtocol, SESSION_PROTOCOL.pastSessions),
      resume: supportsVersion(record.sessionResumeProtocol, SESSION_PROTOCOL.resume),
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
    SESSION_PROTOCOL: SESSION_PROTOCOL,
    SESSION_MAX_AGE_MS: SESSION_MAX_AGE_MS,
    PANEL_STORAGE: PANEL_STORAGE,
    isRecord: isRecord,
    errorMessage: errorMessage,
    parseLine: parseLine,
    createChunkCollector: createChunkCollector,
    sendLine: sendLine,
    isNonEmptyString: isNonEmptyString,
    supportsVersion: supportsVersion,
    normalizePastSession: normalizePastSession,
    normalizePastSessions: normalizePastSessions,
    listPastSessions: listPastSessions,
    parsePastSessionsLine: parsePastSessionsLine,
    selectResumeSession: selectResumeSession,
    buildOpenMessage: buildOpenMessage,
    negotiateSessionCapabilities: negotiateSessionCapabilities,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
