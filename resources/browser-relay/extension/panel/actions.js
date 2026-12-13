// info 侧边栏动作：提交输入、斜杠命令、标签上下文、截图与教学录制
// info 通过上下文注入依赖，便于控制器复用与单测
(function (root) {
  'use strict';

  /**
   * 创建动作集合
   * @param {object} ctx 上下文
   */
  function createActions(ctx) {
    var view = ctx.view;
    var store = ctx.store;
    var composer = ctx.composer;
    var tutorial = ctx.tutorial;

    /** 读取输入框 */
    function input() {
      var element = view.byId('relay-composer');
      return element && typeof element.value === 'string' ? element.value : '';
    }

    /** 写入输入框 */
    function setInput(text) {
      var element = view.byId('relay-composer');
      if (element) {
        element.value = text;
      }
      store.setDraft(text);
    }

    /** 提交输入 */
    async function submit() {
      var text = input();
      var mode = composer.classifySubmit(text, store.getSnapshot().working);
      if (mode === 'empty') {
        return;
      }
      var button = view.byId('relay-send');
      view.setBusy(button, true, '发送中…');
      try {
        if (text.trim().charAt(0) === '/') {
          await runCommand(text);
        } else {
          var sessionKey = await ctx.ensureSession();
          store.appendMessage({ role: 'user', text: text });
          setInput('');
          store.setWorking(true);
          var tags = [];
          if (Array.isArray(ctx.state.chips)) {
            for (var chipIndex = 0; chipIndex < ctx.state.chips.length; chipIndex += 1) {
              var chipTag = composer.tabContextTag(ctx.state.chips[chipIndex]);
              if (chipTag) {
                tags.push(chipTag);
              }
            }
          }
          var sendText = tags.length > 0 ? composer.composePrompt(tags, text) : text;
          var sendBody = { op: 'send', sessionKey: sessionKey, text: sendText };
          var modelKey = store.getSnapshot().modelKey;
          if (modelKey) {
            sendBody.model = modelKey;
          }
          var pending = ctx.state.pendingImage;
          if (pending && pending.data && pending.mimeType) {
            sendBody.images = [pending];
          }
          try {
            await ctx.request(sendBody);
          } catch (error) {
            store.setWorking(false);
            throw error;
          }
          // info 截图随消息一次性消费：发送成功后清空，避免下一条重复附带
          ctx.state.pendingImage = null;
        }
      } catch (error) {
        view.showError(error instanceof Error ? error.message : String(error));
      } finally {
        view.setBusy(button, false, '发送');
      }
    }

    /** 处理斜杠命令 */
    async function runCommand(text) {
      var parsed = composer.parseComposerInput(text);
      if (parsed.kind !== 'command') {
        return;
      }
      setInput('');
      if (parsed.name === 'help') {
        store.appendMessage({ role: 'system', text: '可用命令：/tabs /capture /teach /new /clear /model' });
        return;
      }
      if (parsed.name === 'tabs') {
        await ctx.refreshTabs();
        return;
      }
      if (parsed.name === 'capture') {
        await captureActive();
        return;
      }
      if (parsed.name === 'teach') {
        await startTeach();
        return;
      }
      if (parsed.name === 'new') {
        store.newSession();
        return;
      }
      if (parsed.name === 'clear') {
        var snapshot = store.getSnapshot();
        if (snapshot.activeId) {
          store.removeSession(snapshot.activeId);
        }
        store.newSession();
        return;
      }
      if (parsed.name === 'model') {
        ctx.toggleModelMenu();
        return;
      }
      store.appendMessage({ role: 'system', text: '未知命令：/' + parsed.name, status: 'error' });
    }

    /** 添加当前标签 */
    async function addTab() {
      try {
        var tab = await ctx.activeTab();
        if (!tab) {
          throw new Error('当前窗口没有活动标签');
        }
        ctx.state.chips.push({
          target: 'yuna-tab-' + tab.tabId,
          url: tab.url,
          title: tab.title,
          viewport: null,
        });
        view.renderChips(ctx.state.chips);
      } catch (error) {
        view.showError(error instanceof Error ? error.message : String(error));
      }
    }

    /** 截取当前标签 */
    async function captureActive() {
      var button = view.byId('relay-capture');
      view.setBusy(button, true, '截图中…');
      try {
        var tab = await ctx.activeTab();
        if (!tab) {
          throw new Error('当前窗口没有活动标签');
        }
        var capture = await ctx.request({ op: 'capture', tabId: tab.tabId, mode: 'viewport' });
        view.renderCapture(capture);
        // info 暂存截图，随下一条消息发送（一次性消费）
        ctx.state.pendingImage =
          capture && capture.image && capture.image.data
            ? { data: capture.image.data, mimeType: capture.image.mimeType }
            : null;
        store.appendMessage({
          role: 'system',
          text: ctx.state.pendingImage
            ? '已截取当前标签（将随下条消息发送）：' + (capture.url || tab.url || '')
            : '已截取当前标签：' + (capture.url || tab.url || ''),
        });
      } catch (error) {
        view.showError(error instanceof Error ? error.message : String(error));
      } finally {
        view.setBusy(button, false, '截取当前标签');
      }
    }

    /** 开始教学录制 */
    async function startTeach() {
      var button = view.byId('relay-teach-start');
      view.setBusy(button, true, '启动中…');
      try {
        var tab = await ctx.activeTab();
        if (!tab) {
          throw new Error('当前窗口没有活动标签');
        }
        await ctx.request({ op: 'teachStart', tabId: tab.tabId });
        ctx.state.recording = true;
        ctx.state.teachSteps = [];
        view.renderTeachSteps(ctx.state.teachSteps, function () {});
        view.renderTutorial('');
        var state = view.byId('relay-teach-state');
        if (state) {
          state.textContent = '录制中';
        }
      } catch (error) {
        view.showError(error instanceof Error ? error.message : String(error));
      } finally {
        view.setBusy(button, false, '开始录制');
      }
    }

    /** 停止录制并生成教程 */
    async function stopTeach() {
      var button = view.byId('relay-teach-stop');
      view.setBusy(button, true, '生成中…');
      try {
        var steps = await ctx.request({ op: 'teachStop' });
        ctx.state.recording = false;
        ctx.state.teachSteps = Array.isArray(steps) ? steps : [];
        view.renderTeachSteps(ctx.state.teachSteps, removeStep);
        var state = view.byId('relay-teach-state');
        if (state) {
          state.textContent =
            ctx.state.teachSteps.length > 0 ? '已停止 · ' + ctx.state.teachSteps.length + ' 步' : '未开始';
        }
        if (ctx.state.teachSteps.length > 0) {
          view.renderTutorial(tutorial.generateTutorial(ctx.state.teachSteps, { title: '浏览器操作教程' }));
          store.appendMessage({ role: 'system', text: '已生成教学教程，共 ' + ctx.state.teachSteps.length + ' 步。' });
        }
      } catch (error) {
        view.showError(error instanceof Error ? error.message : String(error));
      } finally {
        view.setBusy(button, false, '停止并生成');
      }
    }

    /** 移除一个录制步骤 */
    function removeStep(at) {
      ctx.state.teachSteps = ctx.state.teachSteps.filter(function (step) {
        return step.at !== at;
      });
      view.renderTeachSteps(ctx.state.teachSteps, removeStep);
    }

    return {
      input: input,
      setInput: setInput,
      submit: submit,
      runCommand: runCommand,
      addTab: addTab,
      captureActive: captureActive,
      startTeach: startTeach,
      stopTeach: stopTeach,
      removeStep: removeStep,
    };
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.panel = root.YunaRelay.panel || {};
  root.YunaRelay.panel.actions = { createActions: createActions };
})(typeof globalThis !== 'undefined' ? globalThis : self);
