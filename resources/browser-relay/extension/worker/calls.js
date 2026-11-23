// info 浏览器中继扩展侧 relay 调用：带编号的 side panel 请求与超时回收
// info 每个连接代际独立，链路断开时统一失败，避免请求悬挂
(function (root) {
  'use strict';

  /** 默认调用超时（毫秒） */
  var DEFAULT_CALL_TIMEOUT_MS = 15000;

  /**
   * 构造调用管理器
   * @param {number} timeoutMs 超时毫秒
   */
  function RelayCalls(timeoutMs) {
    this.timeoutMs = typeof timeoutMs === 'number' ? timeoutMs : DEFAULT_CALL_TIMEOUT_MS;
    this.pending = new Map();
    this.nextId = 1;
  }

  /**
   * 发起一次 relay 调用
   * @param {object} call 调用内容
   * @param {function(object):boolean} send 发送函数
   * @returns {Promise<unknown>} 调用结果
   */
  RelayCalls.prototype.start = function (call, send) {
    var self = this;
    var id = this.nextId;
    this.nextId += 1;
    return new Promise(function (resolve, reject) {
      var accepted = false;
      try {
        accepted = send({ t: 'call', id: id, call: call }) !== false;
      } catch (error) {
        accepted = false;
      }
      if (!accepted) {
        reject(new Error('中继未连接，无法发送请求'));
        return;
      }
      var timer = setTimeout(function () {
        self.pending.delete(id);
        reject(new Error('中继未在超时内响应 ' + String(call && call.op)));
      }, self.timeoutMs);
      self.pending.set(id, { resolve: resolve, reject: reject, timer: timer });
    });
  };

  /**
   * 处理 relay 返回的调用结果
   * @param {object} message callResult 消息
   */
  RelayCalls.prototype.settle = function (message) {
    var pending = this.pending.get(message.id);
    if (!pending) {
      return;
    }
    this.pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.ok === true) {
      pending.resolve(message.result);
    } else {
      pending.reject(new Error(typeof message.error === 'string' ? message.error : '中继调用失败'));
    }
  };

  /**
   * 让全部挂起调用失败
   * @param {string} reason 失败原因
   */
  RelayCalls.prototype.failAll = function (reason) {
    this.pending.forEach(function (pending) {
      clearTimeout(pending.timer);
      pending.reject(new Error(reason));
    });
    this.pending.clear();
  };

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.calls = {
    RelayCalls: RelayCalls,
    DEFAULT_CALL_TIMEOUT_MS: DEFAULT_CALL_TIMEOUT_MS,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
