(function (global) {
  'use strict';

  /**
   * 创建一次性挂起控制器
   * @param {object} io 取消与释放回调
   * @param {number} deadlineMs 挂起上限
   * @returns {object} 挂起控制器
   */
  function createHold(io, deadlineMs) {
    var released = false;
    var committed = false;

    /** 释放浏览器下载 */
    function release() {
      if (released || committed) {
        return;
      }
      released = true;
      try {
        io.suggest();
      } catch {
        // 浏览器可能已经销毁该下载项
      }
    }

    var timer = setTimeout(release, deadlineMs);

    return {
      release: release,
      cancelNative: async function () {
        if (released) {
          throw new Error('determination already released');
        }
        clearTimeout(timer);
        await io.cancel();
        committed = true;
        try {
          await io.erase();
        } catch {
          // 历史记录清理失败不能撤销已经成功的接管
        }
      },
      released: function () {
        return released;
      },
      committed: function () {
        return committed;
      },
      dispose: function () {
        clearTimeout(timer);
      },
    };
  }

  global.YunaInterceptionHold = { createHold: createHold };
})(globalThis);
