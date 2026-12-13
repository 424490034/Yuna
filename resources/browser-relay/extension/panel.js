// info Yuna 侧边栏控制器：连接后台、维护会话状态并绑定视图动作
// info 请求带编号与超时，状态变化自动持久化到 chrome.storage.local
(function () {
  'use strict';

  var api = globalThis.YunaRelay;
  var view = api.panel.view;
  var store = api.panel.session.createPanelStore({});
  var transcript = api.panel.transcript;
  var modelPicker = api.panel.modelPicker;
  var state = { chips: [], teachSteps: [], recording: false };

  /** 侧栏对话会话状态 */
  var panelChat = { sessionKey: '', workspaceRoot: '', waiters: [], opening: false };

  /** 请求超时（毫秒） */
  var REQUEST_TIMEOUT_MS = 15000;
  var port = null;
  var nextRequestId = 1;
  var pending = new Map();
  var saveTimer = null;

  /** 发送请求 */
  function request(body) {
    return new Promise(function (resolve, reject) {
      if (!port) {
        reject(new Error('后台服务未连接'));
        return;
      }
      var id = nextRequestId;
      nextRequestId += 1;
      var timer = setTimeout(function () {
        pending.delete(id);
        reject(new Error('后台响应超时'));
      }, REQUEST_TIMEOUT_MS);
      pending.set(id, { resolve: resolve, reject: reject, timer: timer });
      try {
        port.postMessage({ kind: 'request', id: id, request: body });
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /** 持久化状态 */
  function scheduleSave() {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
    }
    saveTimer = setTimeout(function () {
      saveTimer = null;
      var payload = {};
      payload[api.protocol.PANEL_STORAGE.state] = store.serialize();
      chrome.storage.local.set(payload).catch(function () {});
    }, 200);
  }

  /** 当前活动标签 */
  async function activeTab() {
    var current = await chrome.windows.getCurrent();
    return await request({ op: 'activeTab', windowId: current.id });
  }

  /** 重新渲染 */
  function render() {
    var snapshot = store.getSnapshot();
    view.renderSessions(snapshot);
    view.renderTranscript(transcript.buildTranscript(snapshot.active ? snapshot.active.messages : []));
    view.renderChips(state.chips);
  }

  /** 切换模型菜单 */
  function toggleModelMenu() {
    var menu = view.byId('relay-model-menu');
    if (menu) {
      menu.hidden = !menu.hidden;
    }
  }

  /** 渲染模型菜单 */
  function renderModelMenu() {
    var menu = view.byId('relay-model-menu');
    if (!menu) {
      return;
    }
    var snapshot = store.getSnapshot();
    var search = view.byId('relay-model-search');
    var query = search && typeof search.value === 'string' ? search.value : '';
    var models = modelPicker.filterModels(snapshot.models, query);
    view.renderModels(menu, models, snapshot.modelKey, function (model) {
      store.selectModel(model.key);
      scheduleSave();
      menu.hidden = true;
    });
  }

  /** 刷新标签列表 */
  async function refreshTabs() {
    try {
      var tabs = await request({ op: 'tabs' });
      view.renderTabs(tabs, function (tab) {
        request({ op: 'activateTab', tabId: tab.tabId }).catch(function (error) {
          view.showError(error.message);
        });
      });
    } catch (error) {
      view.showError(error instanceof Error ? error.message : String(error));
    }
  }

  /** 处理后台事件 */
  function handleEvent(event) {
    if (!event || typeof event.event !== 'string') {
      return;
    }
    if (event.event === 'relay') {
      view.renderStatus(event.status);
      return;
    }
    if (event.event === 'teachStep' && state.recording) {
      state.teachSteps.push(event.step);
      view.renderTeachSteps(state.teachSteps, actions.removeStep);
      return;
    }
    if (event.event === 'panel' && event.frame) {
      applyPanelFrame(event.frame);
      return;
    }
    store.ingestEvent(event);
  }

  /** 连接后台端口 */
  function connect() {
    port = chrome.runtime.connect({ name: api.protocol.PANEL_PORT });
    port.onMessage.addListener(function (message) {
      if (!message || typeof message !== 'object') {
        return;
      }
      if (message.kind === 'event') {
        handleEvent(message.event);
        return;
      }
      if (message.kind === 'response' && typeof message.id === 'number') {
        var entry = pending.get(message.id);
        if (!entry) {
          return;
        }
        pending.delete(message.id);
        clearTimeout(entry.timer);
        if (message.ok === true) {
          entry.resolve(message.result);
        } else {
          entry.reject(new Error(typeof message.error === 'string' ? message.error : '请求失败'));
        }
      }
    });
    port.onDisconnect.addListener(function () {
      port = null;
      pending.forEach(function (entry) {
        clearTimeout(entry.timer);
        entry.reject(new Error('后台端口已断开'));
      });
      pending.clear();
      view.showError('后台服务已断开，正在重连…');
      setTimeout(connect, 1500);
    });
    port.postMessage({ kind: 'hello' });
    void refreshTabs();
  }

  /** 初始化状态与连接 */
  async function initialize() {
    var stored = await chrome.storage.local.get([
      api.protocol.PANEL_STORAGE.state,
      api.protocol.PANEL_STORAGE.models,
    ]);
    store.hydrate(stored[api.protocol.PANEL_STORAGE.state]);
    var savedModels = modelPicker.normalizeModels(stored[api.protocol.PANEL_STORAGE.models]);
    store.setModels(savedModels, store.getSnapshot().modelKey);
    render();
    store.subscribe(render);
    store.subscribe(scheduleSave);
    connect();
    try {
      var remote = await request({ op: 'models' });
      var merged = modelPicker.normalizeModels(Array.isArray(remote) ? remote : []);
      if (merged.length > 0) {
        store.setModels(merged, store.getSnapshot().modelKey);
        var patch = {};
        patch[api.protocol.PANEL_STORAGE.models] = merged;
        await chrome.storage.local.set(patch);
      }
    } catch (error) {
      // 模型目录缺失时保留本地模型
    }
  }

  /** 应用一条主进程对话帧 */
  function applyPanelFrame(frame) {
    var op = frame && typeof frame.op === 'string' ? frame.op : '';
    if (op === 'ready') {
      panelChat.sessionKey = typeof frame.sessionKey === 'string' ? frame.sessionKey : '';
      panelChat.opening = false;
      if (typeof frame.workspaceRoot === 'string' && frame.workspaceRoot) {
        panelChat.workspaceRoot = frame.workspaceRoot;
        var workspaceEl = view.byId('relay-workspace');
        if (workspaceEl) {
          workspaceEl.textContent = '工作区：' + frame.workspaceRoot;
        }
      }
      if (Array.isArray(frame.models)) {
        store.setModels(modelPicker.normalizeModels(frame.models), store.getSnapshot().modelKey);
      }
      var waiters = panelChat.waiters;
      panelChat.waiters = [];
      waiters.forEach(function (resolve) {
        resolve(panelChat.sessionKey);
      });
      return;
    }
    if (op === 'models' && Array.isArray(frame.models)) {
      store.setModels(modelPicker.normalizeModels(frame.models), store.getSnapshot().modelKey);
      return;
    }
    if (op === 'delta') {
      if (typeof frame.text === 'string') {
        store.appendAssistantDelta(frame.text, frame.kind === 'thinking' ? 'thinking' : 'text');
      }
      return;
    }
    if (op === 'done') {
      store.finishAssistant(frame.status);
      store.setWorking(false);
      return;
    }
    if (op === 'error') {
      store.setWorking(false);
      view.showError(typeof frame.message === 'string' ? frame.message : '对话失败');
    }
  }

  /** 确保侧栏对话会话已建立，返回 sessionKey */
  function ensureSession() {
    if (panelChat.sessionKey) {
      return Promise.resolve(panelChat.sessionKey);
    }
    var promise = new Promise(function (resolve, reject) {
      panelChat.waiters.push(resolve);
      setTimeout(function () {
        var index = panelChat.waiters.indexOf(resolve);
        if (index >= 0) {
          panelChat.waiters.splice(index, 1);
          reject(new Error('建立会话超时'));
        }
      }, 15000);
    });
    if (!panelChat.opening) {
      panelChat.opening = true;
      request({ op: 'open', title: '浏览器对话' }).catch(function (error) {
        panelChat.opening = false;
        view.showError(error instanceof Error ? error.message : String(error));
      });
    }
    return promise;
  }

  var actions = api.panel.actions.createActions({
    view: view,
    store: store,
    composer: api.panel.composer,
    tutorial: api.teach.tutorial,
    request: request,
    activeTab: activeTab,
    refreshTabs: refreshTabs,
    toggleModelMenu: toggleModelMenu,
    state: state,
    ensureSession: ensureSession,
  });

  view.byId('relay-new-session').addEventListener('click', function () {
    store.newSession();
  });
  view.byId('relay-session-select').addEventListener('change', function (event) {
    store.selectSession(event.target.value);
  });
  view.byId('relay-model-button').addEventListener('click', function () {
    renderModelMenu();
    toggleModelMenu();
  });
  view.byId('relay-model-search').addEventListener('input', function () {
    renderModelMenu();
  });
  view.byId('relay-add-tab').addEventListener('click', function () {
    void actions.addTab();
  });
  view.byId('relay-capture').addEventListener('click', function () {
    void actions.captureActive();
  });
  view.byId('relay-send').addEventListener('click', function () {
    void actions.submit();
  });
  view.byId('relay-teach-start').addEventListener('click', function () {
    void actions.startTeach();
  });
  view.byId('relay-teach-stop').addEventListener('click', function () {
    void actions.stopTeach();
  });
  view.byId('relay-composer').addEventListener('input', function (event) {
    store.setDraft(event.target.value);
  });
  void initialize();
})();
