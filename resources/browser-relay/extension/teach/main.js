// info 教学录制主入口：接收后台开始停止命令并上报清洗后的步骤
// info 页面事件细节交给 teach/events，密码与隐藏输入不记录值
(function () {
  'use strict';

  var scope = typeof globalThis !== 'undefined' ? globalThis : self;
  if (scope.__yunaTeachInstalled) {
    return;
  }
  scope.__yunaTeachInstalled = true;

  var recorderApi = scope.YunaRelay.teach.recorder;
  var eventsApi = scope.YunaRelay.teach.events;
  var recorder = recorderApi.createTeachRecorder({});

  /** 上报一步 */
  function send(step) {
    var clean = recorderApi.sanitizeStep(step, Date.now());
    if (!clean) {
      return Promise.resolve();
    }
    return chrome.runtime.sendMessage({ omp: 'teach-step', step: clean }).catch(function () {});
  }

  var events = eventsApi.createTeachEvents({ send: send });

  /** 处理后台命令 */
  function handle(message, _sender, respond) {
    if (!message || message.omp !== 'teach') {
      return false;
    }
    if (message.op === 'ping') {
      respond(true);
      return false;
    }
    if (message.op === 'start') {
      recorder.start();
      events.start();
      respond(true);
      return false;
    }
    if (message.op === 'stop') {
      recorder.stop();
      void events.stop().then(function () {
        respond(true);
      });
      return true;
    }
    respond(false);
    return false;
  }

  chrome.runtime.onMessage.addListener(handle);
})();
