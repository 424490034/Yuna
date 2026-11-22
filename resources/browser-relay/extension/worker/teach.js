// info 教学录制汇聚：记录当前录制标签、补齐截图并在停止时一次性导出
// info 截图失败不影响步骤本身，错误只记录在步骤字段
(function (root) {
  'use strict';

  /** 截图步骤上限，避免导出过重 */
  var SHOT_LIMIT = 16;

  /**
   * 创建录制汇聚器
   * @param {{capture?: function(number):Promise<object|null>, now?: function():number}} options 选项
   */
  function createTeachCollector(options) {
    var settings = options && typeof options === 'object' ? options : {};
    var capture = typeof settings.capture === 'function' ? settings.capture : null;
    var now = typeof settings.now === 'function' ? settings.now : function () { return Date.now(); };
    var tabId = null;
    var steps = [];
    var pending = [];

    /** 开始一轮录制 */
    function start(targetTabId) {
      tabId = typeof targetTabId === 'number' ? targetTabId : null;
      steps = [];
      pending = [];
    }

    /**
     * 追加一步并在后台补截图
     * @param {object} step 步骤
     */
    function add(step) {
      if (tabId === null || !step || typeof step !== 'object') {
        return null;
      }
      var record = Object.assign({}, step);
      if (typeof record.at !== 'number') {
        record.at = now();
      }
      steps.push(record);
      if (capture && steps.length <= SHOT_LIMIT && tabId !== null) {
        var shot = capture(tabId)
          .then(function (image) {
            if (image) {
              record.screenshot = image;
            }
            return record;
          })
          .catch(function () {
            return record;
          });
        pending.push(shot);
      }
      return record;
    }

    /** 停止并等待截图完成 */
    async function take() {
      await Promise.allSettled(pending);
      pending = [];
      var result = steps.slice().sort(function (a, b) {
        return a.at - b.at;
      });
      tabId = null;
      steps = [];
      return result;
    }

    /** 当前是否在录制 */
    function isRecording() {
      return tabId !== null;
    }

    /** 当前录制标签 */
    function currentTab() {
      return tabId;
    }

    return {
      SHOT_LIMIT: SHOT_LIMIT,
      start: start,
      add: add,
      take: take,
      isRecording: isRecording,
      currentTab: currentTab,
    };
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.teach = root.YunaRelay.teach || {};
  root.YunaRelay.teach.collector = {
    createTeachCollector: createTeachCollector,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
