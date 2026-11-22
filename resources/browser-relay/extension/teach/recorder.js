// info 教学录制步骤仓库：开始停止、步骤清洗、去重与导出
// info 只保存结构化步骤，截图与旁白由外层补充
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.teach = root.YunaRelay.teach || {};
  root.YunaRelay.teach.recorder = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  /** 文本最大保留长度 */
  var TEXT_LIMIT = 120;

  /** 支持的步骤类型 */
  var KINDS = { click: true, type: true, key: true, select: true, navigate: true };

  /** 压缩并截断文本 */
  function trimText(value) {
    if (typeof value !== 'string') {
      return undefined;
    }
    var text = value.replace(/\s+/g, ' ').trim();
    return text === '' ? undefined : text.slice(0, TEXT_LIMIT);
  }

  /** 清洗单步：丢弃未知类型，裁剪文本，敏感输入不保留值 */
  function sanitizeStep(raw, now) {
    if (!raw || typeof raw !== 'object' || !KINDS[raw.kind]) {
      return null;
    }
    var viewport = raw.viewport && typeof raw.viewport === 'object' ? raw.viewport : { width: 0, height: 0 };
    var step = {
      kind: raw.kind,
      url: typeof raw.url === 'string' ? raw.url : '',
      title: typeof raw.title === 'string' ? raw.title : '',
      viewport: {
        width: typeof viewport.width === 'number' ? viewport.width : 0,
        height: typeof viewport.height === 'number' ? viewport.height : 0,
      },
      at: typeof raw.at === 'number' ? raw.at : now,
    };
    if (typeof raw.role === 'string' && raw.role !== '') {
      step.role = raw.role;
    }
    var name = trimText(raw.name);
    if (name) {
      step.name = name;
    }
    if (typeof raw.selector === 'string' && raw.selector !== '') {
      step.selector = raw.selector;
    }
    var text = trimText(raw.text);
    if (text) {
      step.text = text;
    }
    if (raw.sensitive !== true && typeof raw.value === 'string') {
      step.value = raw.value.slice(0, 500);
    }
    if (step.kind === 'key' && typeof raw.key === 'string' && raw.key !== '') {
      step.key = raw.key;
    }
    if (typeof raw.x === 'number' && typeof raw.y === 'number') {
      step.x = Math.round(raw.x);
      step.y = Math.round(raw.y);
    }
    if (typeof raw.narration === 'string' && raw.narration.trim() !== '') {
      step.narration = raw.narration.trim();
    }
    return step;
  }

  /**
   * 创建录制仓库
   * @param {{now?: function():number}} options 选项
   */
  function createTeachRecorder(options) {
    var settings = options && typeof options === 'object' ? options : {};
    var now = typeof settings.now === 'function' ? settings.now : function () { return Date.now(); };
    var recording = false;
    var steps = [];

    /** 开始录制并清空旧步骤 */
    function start() {
      recording = true;
      steps = [];
    }

    /** 停止录制 */
    function stop() {
      recording = false;
    }

    /** 是否正在录制 */
    function isRecording() {
      return recording;
    }

    /** 追加一步 */
    function add(raw) {
      if (!recording) {
        return null;
      }
      var step = sanitizeStep(raw, now());
      if (!step) {
        return null;
      }
      steps.push(step);
      return step;
    }

    /** 按时间移除一步 */
    function remove(at) {
      steps = steps.filter(function (step) {
        return step.at !== at;
      });
    }

    /** 合并最后一步的旁白 */
    function narrate(text) {
      var value = typeof text === 'string' ? text.trim() : '';
      if (value === '' || steps.length === 0) {
        return;
      }
      var last = steps[steps.length - 1];
      var merged = last.narration ? last.narration + ' ' + value : value;
      steps[steps.length - 1] = Object.assign({}, last, { narration: merged });
    }

    /** 导出步骤副本 */
    function take() {
      return steps.slice();
    }

    /** 清空步骤 */
    function clear() {
      steps = [];
    }

    return {
      start: start,
      stop: stop,
      isRecording: isRecording,
      add: add,
      remove: remove,
      narrate: narrate,
      take: take,
      clear: clear,
    };
  }

  return {
    TEXT_LIMIT: TEXT_LIMIT,
    sanitizeStep: sanitizeStep,
    createTeachRecorder: createTeachRecorder,
  };
});
