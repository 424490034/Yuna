// info 教学录制页面事件：点击、输入、选择、按键与提交的捕获与步骤描述
// info 密码与隐藏输入不记录值，输入停顿后合并
(function (root) {
  'use strict';

  /** 输入停顿合并时间 */
  var TYPING_IDLE_MS = 450;

  /**
   * 创建事件采集器
   * @param {{send: function(object):void}} options 选项
   */
  function createTeachEvents(options) {
    var send = options.send;
    var dom = root.YunaRelay.teach.dom;
    var listeners = null;
    var pending = null;
    var delivery = new Set();

    /** 发送并跟踪投递 */
    function deliver(step) {
      var sent = Promise.resolve(send(step));
      delivery.add(sent);
      sent.then(function () {
        delivery.delete(sent);
      }, function () {
        delivery.delete(sent);
      });
    }

    /** 输入值 */
    function typingValue(element) {
      if (element instanceof HTMLInputElement) {
        if (dom.privateInput(element)) {
          return undefined;
        }
        var allowed = ['text', 'search', 'email', 'url', 'tel', 'number'];
        return allowed.indexOf(element.type) >= 0 ? element.value : undefined;
      }
      if (element instanceof HTMLTextAreaElement) {
        return element.value;
      }
      if (element instanceof HTMLElement && element.isContentEditable) {
        return element.innerText;
      }
      return undefined;
    }

    /** 选择值 */
    function selectionValue(element) {
      if (element instanceof HTMLSelectElement) {
        return element.multiple
          ? Array.from(element.selectedOptions, function (option) {
              return option.value;
            }).join('\n')
          : element.value;
      }
      if (element instanceof HTMLInputElement) {
        if (dom.privateInput(element)) {
          return undefined;
        }
        if (element.type === 'checkbox' || element.type === 'radio') {
          return element.checked ? element.value : '';
        }
        var allowed = ['date', 'datetime-local', 'month', 'week', 'time', 'color', 'range'];
        return allowed.indexOf(element.type) >= 0 ? element.value : undefined;
      }
      return undefined;
    }

    /** 刷新待发送输入 */
    function flush() {
      if (!pending) {
        return;
      }
      var step = pending.step;
      var element = pending.element;
      clearTimeout(pending.timer);
      pending = null;
      if (dom.privateInput(element)) {
        return;
      }
      deliver(step);
    }

    /** 输入事件 */
    function onInput(event) {
      if (!event.isTrusted || (event instanceof InputEvent && event.isComposing)) {
        return;
      }
      var element = dom.targetFor(event);
      if (!element) {
        return;
      }
      var value = typingValue(element);
      if (value === undefined) {
        return;
      }
      if (pending && pending.element !== element) {
        flush();
      }
      if (pending) {
        clearTimeout(pending.timer);
        pending.step.value = value;
        pending.step.at = Date.now();
        pending.timer = setTimeout(flush, TYPING_IDLE_MS);
        return;
      }
      var step = dom.describe('type', element);
      step.value = value;
      pending = { element: element, step: step, timer: setTimeout(flush, TYPING_IDLE_MS) };
    }

    /** 点击事件 */
    function onClick(event) {
      if (!event.isTrusted) {
        return;
      }
      var target = dom.targetFor(event);
      if (!target) {
        return;
      }
      flush();
      var step = dom.describe('click', target);
      step.x = event.clientX;
      step.y = event.clientY;
      deliver(step);
    }

    /** 选择事件 */
    function onChange(event) {
      if (!event.isTrusted) {
        return;
      }
      var target = dom.targetFor(event);
      if (!target) {
        return;
      }
      flush();
      var value = selectionValue(target);
      if (value === undefined) {
        return;
      }
      var step = dom.describe('select', target);
      step.value = value;
      step.sensitive = dom.privateInput(target);
      deliver(step);
    }

    /** 按键事件 */
    function onKey(event) {
      if (!event.isTrusted || event.isComposing || event.repeat) {
        return;
      }
      if (event.key !== 'Enter' && event.key !== 'Escape' && event.key !== 'Tab') {
        return;
      }
      var target = dom.targetFor(event);
      if (!target) {
        return;
      }
      flush();
      var step = dom.describe('key', target);
      step.key = event.key;
      deliver(step);
    }

    /** 表单提交 */
    function onSubmit(event) {
      if (!event.isTrusted || !(event.target instanceof HTMLFormElement)) {
        return;
      }
      flush();
      if (!event.submitter) {
        var step = dom.describe('key', event.target);
        step.key = 'Enter';
        deliver(step);
      }
    }

    /** 开始监听 */
    function start() {
      if (listeners) {
        return;
      }
      listeners = new AbortController();
      var options = { capture: true, signal: listeners.signal };
      document.addEventListener('click', onClick, options);
      document.addEventListener('input', onInput, options);
      document.addEventListener('compositionend', onInput, options);
      document.addEventListener('change', onChange, options);
      document.addEventListener('keydown', onKey, options);
      document.addEventListener('submit', onSubmit, options);
      window.addEventListener('pagehide', flush, options);
    }

    /** 停止监听并等待已采集步骤投递完成 */
    function stop() {
      if (listeners) {
        listeners.abort();
        listeners = null;
      }
      flush();
      return Promise.allSettled(Array.from(delivery)).then(function () {});
    }

    return { start: start, stop: stop };
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.teach = root.YunaRelay.teach || {};
  root.YunaRelay.teach.events = { createTeachEvents: createTeachEvents };
})(typeof globalThis !== 'undefined' ? globalThis : self);
