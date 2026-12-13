// info 侧边栏会话状态：会话增删选、消息追加、模型选择、草稿与运行状态
// info 状态纯内存并可序列化，持久化由调用方负责
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.panel = root.YunaRelay.panel || {};
  root.YunaRelay.panel.session = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  var scope = typeof globalThis !== 'undefined' ? globalThis : self;
  var core = scope.YunaRelay.panel.sessionCore;

  /**
   * 创建会话仓库
   * @param {{now?: function():number, seed?: number}} options 选项
   */
  function createPanelStore(options) {
    var settings = options && typeof options === 'object' ? options : {};
    var now = typeof settings.now === 'function' ? settings.now : function () { return Date.now(); };
    var seed = typeof settings.seed === 'number' ? settings.seed : 1;
    var listeners = new Set();
    var state = {
      sessions: [],
      activeId: '',
      models: [],
      modelKey: '',
      draft: '',
      working: false,
      status: 'idle',
    };
    /** 通知订阅者 */
    function notify() {
      var snapshot = getSnapshot();
      listeners.forEach(function (listener) {
        listener(snapshot);
      });
    }
    /** 读取当前会话 */
    function activeSession() {
      for (var index = 0; index < state.sessions.length; index += 1) {
        if (state.sessions[index].id === state.activeId) {
          return state.sessions[index];
        }
      }
      return null;
    }
    /** 新建会话并选中 */
    function newSession(title) {
      seed += 1;
      var session = core.createSession(core.nextId('session', seed), title, now(), state.modelKey);
      state.sessions.push(session);
      state.activeId = session.id;
      state.draft = '';
      notify();
      return session;
    }
    /** 选择会话 */
    function selectSession(id) {
      for (var index = 0; index < state.sessions.length; index += 1) {
        if (state.sessions[index].id === id) {
          state.activeId = id;
          state.draft = '';
          notify();
          return true;
        }
      }
      return false;
    }
    /** 删除会话 */
    function removeSession(id) {
      var kept = state.sessions.filter(function (session) {
        return session.id !== id;
      });
      if (kept.length === state.sessions.length) {
        return false;
      }
      state.sessions = kept;
      if (state.activeId === id) {
        state.activeId = kept.length > 0 ? kept[kept.length - 1].id : '';
      }
      notify();
      return true;
    }
    /** 追加消息 */
    function appendMessage(message) {
      if (!message || typeof message !== 'object') {
        return null;
      }
      var session = activeSession();
      if (!session) {
        session = newSession();
      }
      seed += 1;
      var entry = {
        id: typeof message.id === 'string' && message.id !== '' ? message.id : core.nextId('message', seed),
        role: typeof message.role === 'string' ? message.role : 'assistant',
        text: typeof message.text === 'string' ? message.text : '',
        name: typeof message.name === 'string' ? message.name : undefined,
        args: message.args && typeof message.args === 'object' ? message.args : undefined,
        status: typeof message.status === 'string' ? message.status : 'done',
        at: typeof message.at === 'number' ? message.at : now(),
      };
      session.messages.push(entry);
      session.updatedAt = entry.at;
      if (entry.role === 'user' && session.title === '新会话') {
        session.title = core.titleFromText(entry.text, session.title);
      }
      notify();
      return entry;
    }
    /** 更新草稿 */
    function setDraft(text) {
      var next = typeof text === 'string' ? text : '';
      if (state.draft === next) {
        return;
      }
      state.draft = next;
      notify();
    }
    /** 设置模型列表并校正选择 */
    function setModels(models, modelKey) {
      state.models = Array.isArray(models) ? models.slice() : [];
      var exists = state.models.some(function (model) {
        return model.key === modelKey;
      });
      state.modelKey = exists ? modelKey : state.models.length > 0 ? state.models[0].key : '';
      var session = activeSession();
      if (session) {
        session.modelKey = state.modelKey;
      }
      notify();
    }
    /** 切换当前模型 */
    function selectModel(modelKey) {
      state.modelKey = typeof modelKey === 'string' ? modelKey : '';
      var session = activeSession();
      if (session) {
        session.modelKey = state.modelKey;
      }
      notify();
    }
    /** 设置运行状态 */
    function setWorking(working) {
      state.working = working === true;
      notify();
    }
    /** 设置连接或会话状态文案 */
    function setStatus(status) {
      var next = typeof status === 'string' ? status : 'idle';
      if (state.status === next) {
        return;
      }
      state.status = next;
      notify();
    }
    /** 消费后台事件 */
    function ingestEvent(event) {
      if (!event || typeof event !== 'object') {
        return null;
      }
      if (event.event === 'relay' && event.status) {
        setStatus(event.status.connected ? 'connected' : 'disconnected');
        return null;
      }
      if (event.event === 'teachStep' && event.step) {
        appendMessage({
          role: 'tool',
          name: 'teach',
          text: '录制步骤已保存',
          args: { at: event.step.at },
          at: event.step.at,
        });
        return event.step;
      }
      if (event.event === 'scheduledRun') {
        appendMessage({ role: 'system', text: '定时任务已触发: ' + String(event.shortcutId) });
        return null;
      }
      return null;
    }
    /** 导出快照 */
    function getSnapshot() {
      return core.snapshotState(state, activeSession());
    }
    /** 序列化为可持久化数据 */
    function serialize() {
      return core.serializeState(state);
    }
    /** 从持久化数据恢复；损坏数据忽略 */
    function hydrate(raw) {
      var parsed = core.parseState(raw);
      if (!parsed) {
        return false;
      }
      state.sessions = parsed.sessions;
      state.activeId = parsed.activeId;
      if (!activeSession()) {
        state.activeId = state.sessions.length > 0 ? state.sessions[state.sessions.length - 1].id : '';
      }
      state.modelKey = parsed.modelKey;
      state.draft = parsed.draft;
      notify();
      return true;
    }
    /** 订阅状态变化 */
    function subscribe(listener) {
      if (typeof listener !== 'function') {
        return function () {};
      }
      listeners.add(listener);
      return function () {
        listeners.delete(listener);
      };
    }

    /** 追加助手流式增量（合并到同一条 streaming 助手消息） */
    function appendAssistantDelta(text, kind) {
      var next = typeof text === 'string' ? text : '';
      if (next === '') {
        return;
      }
      var session = activeSession();
      if (!session) {
        session = newSession();
      }
      var last = session.messages[session.messages.length - 1];
      if (!last || last.role !== 'assistant' || last.status !== 'streaming') {
        seed += 1;
        last = {
          id: core.nextId('message', seed),
          role: 'assistant',
          text: '',
          status: 'streaming',
          at: now(),
        };
        if (kind === 'thinking') {
          last.name = 'thinking';
        }
        session.messages.push(last);
      }
      last.text += next;
      session.updatedAt = now();
      notify();
    }

    /** 结束当前流式助手消息 */
    function finishAssistant(status) {
      var session = activeSession();
      if (!session) {
        return;
      }
      var last = session.messages[session.messages.length - 1];
      if (last && last.role === 'assistant' && last.status === 'streaming') {
        last.status = status === 'aborted' ? 'aborted' : 'done';
        session.updatedAt = now();
        notify();
      }
    }

    newSession();
    return {
      newSession: newSession,
      selectSession: selectSession,
      removeSession: removeSession,
      appendMessage: appendMessage,
      setDraft: setDraft,
      setModels: setModels,
      selectModel: selectModel,
      setWorking: setWorking,
      setStatus: setStatus,
      ingestEvent: ingestEvent,
      getSnapshot: getSnapshot,
      serialize: serialize,
      hydrate: hydrate,
      subscribe: subscribe,
      appendAssistantDelta: appendAssistantDelta,
      finishAssistant: finishAssistant,
    };
  }

  return {
    createPanelStore: createPanelStore,
  };
});
