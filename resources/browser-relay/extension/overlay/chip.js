// info 页面浮层动作提示：箭头旁提示条的位置计算与手势动词命名
// info 纯函数，不访问 DOM，便于单测覆盖边界
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.overlay = root.YunaRelay.overlay || {};
  root.YunaRelay.overlay.chip = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  /** 提示条与视口边缘保持的间距 */
  var EDGE_GAP = 8;

  /** 提示条默认高度 */
  var CHIP_HEIGHT = 22;

  /** 拖拽判定阈值（像素） */
  var DRAG_SLOP = 3;

  /**
   * 计算提示条相对箭头尖端的偏移
   * @param {{x:number,y:number}} cursor 箭头位置
   * @param {number} width 提示条宽度
   * @param {{width:number,height:number}} viewport 视口尺寸
   */
  function placeChip(cursor, width, viewport) {
    var bottom = cursor.y + 38 > viewport.height - EDGE_GAP;
    var flipped = cursor.x + (bottom ? 24 : 13) + width > viewport.width - EDGE_GAP;
    var wanted = bottom ? (flipped ? -6 - width : 24) : flipped ? 8 - width : 13;
    var dy = bottom
      ? Math.min(2, viewport.height - 30 - cursor.y)
      : flipped
        ? 18
        : 16;
    var dx = Math.max(EDGE_GAP - cursor.x, Math.min(viewport.width - EDGE_GAP - width - cursor.x, wanted));
    return { dx: dx, dy: dy, flipped: flipped, bottom: bottom };
  }

  /** 未发生输入前的手势状态 */
  var NO_GESTURE = { pressedAt: null, dragging: false };

  /**
   * 把一个已确认输入折叠进手势并给出动词
   * @param {{pressedAt:object|null,dragging:boolean}} gesture 当前手势
   * @param {object} input 输入
   */
  function nameInput(gesture, input) {
    switch (input.kind) {
      case 'press':
        return { gesture: { pressedAt: { x: input.x, y: input.y }, dragging: false }, verb: 'Clicking' };
      case 'move': {
        var pressedAt = gesture.pressedAt;
        if (!pressedAt) {
          return { gesture: gesture, verb: 'Moving' };
        }
        var distance = Math.hypot(input.x - pressedAt.x, input.y - pressedAt.y);
        var dragging = gesture.dragging || distance > DRAG_SLOP;
        return { gesture: { pressedAt: pressedAt, dragging: dragging }, verb: dragging ? 'Dragging' : 'Clicking' };
      }
      case 'release':
        return { gesture: NO_GESTURE, verb: gesture.dragging ? 'Dragging' : 'Clicking' };
      case 'wheel':
        return { gesture: gesture, verb: 'Scrolling' };
      case 'key':
        return { gesture: gesture, verb: 'Typing' };
      default:
        return { gesture: gesture, verb: 'Moving' };
    }
  }

  return {
    EDGE_GAP: EDGE_GAP,
    CHIP_HEIGHT: CHIP_HEIGHT,
    DRAG_SLOP: DRAG_SLOP,
    NO_GESTURE: NO_GESTURE,
    placeChip: placeChip,
    nameInput: nameInput,
  };
});
