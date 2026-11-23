// info 会话核心数据：标识、初始会话、标题与持久化编解码
// info 不包含状态容器，供会话仓库复用
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.panel = root.YunaRelay.panel || {};
  root.YunaRelay.panel.sessionCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  /** 生成带前缀的标识 */
  function nextId(prefix, seed) {
    return prefix + '-' + String(seed);
  }

  /** 创建空会话 */
  function createSession(id, title, now, modelKey) {
    return {
      id: id,
      title: typeof title === 'string' && title !== '' ? title : '新会话',
      createdAt: now,
      updatedAt: now,
      modelKey: typeof modelKey === 'string' ? modelKey : '',
      messages: [],
    };
  }

  /** 使用首条用户消息生成标题 */
  function titleFromText(text, fallback) {
    var value = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
    return value === '' ? fallback : value.slice(0, 30);
  }

  /** 导出状态快照 */
  function snapshotState(state, activeSession) {
    return {
      sessions: state.sessions.map(function (item) {
        return {
          id: item.id,
          title: item.title,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          modelKey: item.modelKey,
          messageCount: item.messages.length,
        };
      }),
      activeId: state.activeId,
      active: activeSession
        ? {
            id: activeSession.id,
            title: activeSession.title,
            modelKey: activeSession.modelKey,
            messages: activeSession.messages.slice(),
          }
        : null,
      models: state.models.slice(),
      modelKey: state.modelKey,
      draft: state.draft,
      working: state.working,
      status: state.status,
    };
  }

  /** 序列化持久化数据 */
  function serializeState(state) {
    return JSON.stringify({
      sessions: state.sessions,
      activeId: state.activeId,
      modelKey: state.modelKey,
      draft: state.draft,
    });
  }

  /** 解析持久化数据，损坏时返回 null */
  function parseState(raw) {
    try {
      var parsed = typeof raw === 'string' && raw !== '' ? JSON.parse(raw) : null;
      if (!parsed || !Array.isArray(parsed.sessions)) {
        return null;
      }
      return {
        sessions: parsed.sessions.filter(function (session) {
          return session && typeof session.id === 'string' && Array.isArray(session.messages);
        }),
        activeId: typeof parsed.activeId === 'string' ? parsed.activeId : '',
        modelKey: typeof parsed.modelKey === 'string' ? parsed.modelKey : '',
        draft: typeof parsed.draft === 'string' ? parsed.draft : '',
      };
    } catch (error) {
      return null;
    }
  }

  return {
    nextId: nextId,
    createSession: createSession,
    titleFromText: titleFromText,
    snapshotState: snapshotState,
    serializeState: serializeState,
    parseState: parseState,
  };
});
