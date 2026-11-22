// info 页面浮层存在感：工作标签、等待输入、分组提示与停止反馈的状态投影
// info 纯函数，返回哪些界面元素可见与文案
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.overlay = root.YunaRelay.overlay || {};
  root.YunaRelay.overlay.presence = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  /** 标签停留的边 */
  function edgeFor(activity, role, dodging) {
    if (role !== 'main' || activity.state !== 'working') {
      return 'top';
    }
    return dodging ? 'bottom' : 'top';
  }

  /**
   * 投影浮层存在感状态
   * @param {object} activity 会话活动
   * @param {{role?:string,edgeEnabled?:boolean,dismissed?:string|null,dodging?:boolean}} options 选项
   */
  function derivePresence(activity, options) {
    var settings = options && typeof options === 'object' ? options : {};
    var role = settings.role === 'secondary' ? 'secondary' : 'main';
    var edgeEnabled = settings.edgeEnabled !== false;
    var dismissed = typeof settings.dismissed === 'string' ? settings.dismissed : null;
    var current = activity && typeof activity === 'object' ? activity : { state: 'idle' };
    var working = current.state === 'working';
    var waiting = current.state === 'waiting';
    var pill = role === 'secondary' && current.state !== 'idle' && current.session !== dismissed;
    var label = '';
    if (working) {
      label = typeof current.label === 'string' && current.label !== '' ? current.label : '正在处理';
    }
    return {
      edge: edgeFor(current, role, settings.dodging === true),
      glow: edgeEnabled && working,
      frame: edgeEnabled && working && role === 'main',
      tag: role === 'main' && working,
      ask: role === 'main' && waiting,
      screenEdge: role === 'main' && (working || waiting),
      stop: working && current.canStop === true,
      label: role === 'main' && working ? label : '',
      pill: pill,
      pillText: pill
        ? working
          ? '会话正在这组标签中工作'
          : '会话在这组标签中等待输入'
        : '',
    };
  }

  /** 停止按钮的反馈文案 */
  function stopFeedback(delivered) {
    return delivered === true ? '正在停止' : '停止请求未送达，请打开侧边栏';
  }

  return {
    derivePresence: derivePresence,
    stopFeedback: stopFeedback,
  };
});
