// info 页面浮层指针：停靠点、坐标裁剪与输入投影
// info 只计算状态，动画与绘制由浮层主入口负责
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.overlay = root.YunaRelay.overlay || {};
  root.YunaRelay.overlay.pointer = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  var scope = typeof globalThis !== 'undefined' ? globalThis : self;
  var chip = scope.YunaRelay && scope.YunaRelay.overlay ? scope.YunaRelay.overlay.chip : null;

  /** 停靠点相对左下角的偏移 */
  var REST_LEFT = 18;
  var REST_BOTTOM = 35;

  /**
   * 计算停靠点
   * @param {{width:number,height:number}} viewport 视口
   */
  function restPoint(viewport) {
    return { x: REST_LEFT, y: Math.max(0, viewport.height - REST_BOTTOM) };
  }

  /**
   * 把坐标限制在视口内
   * @param {{x:number,y:number}} point 坐标
   * @param {{width:number,height:number}} viewport 视口
   */
  function clampPoint(point, viewport) {
    var x = Math.min(Math.max(0, point.x), Math.max(0, viewport.width));
    var y = Math.min(Math.max(0, point.y), Math.max(0, viewport.height));
    return { x: x, y: y };
  }

  /** 初始指针状态 */
  function createState(viewport) {
    return {
      point: restPoint(viewport),
      aim: null,
      gesture: chip ? chip.NO_GESTURE : { pressedAt: null, dragging: false },
      verb: 'Moving',
      pressedAt: null,
      ringAt: null,
    };
  }

  /**
   * 投影一次已确认输入
   * @param {object} state 当前状态
   * @param {object} input 输入
   * @param {{width:number,height:number}} viewport 视口
   */
  function applyInput(state, input, viewport) {
    var naming = chip ? chip.nameInput(state.gesture, input) : { gesture: state.gesture, verb: 'Moving' };
    var next = {
      point: state.point,
      aim: state.aim,
      gesture: naming.gesture,
      verb: naming.verb,
      pressedAt: input.kind === 'press' ? { x: input.x, y: input.y } : null,
      ringAt: input.kind === 'press' ? { x: input.x, y: input.y } : null,
    };
    if (input.kind === 'key') {
      next.aim = state.aim;
    } else if (typeof input.x === 'number' && typeof input.y === 'number') {
      next.point = clampPoint({ x: input.x, y: input.y }, viewport);
      next.aim = next.point;
    }
    return next;
  }

  /** 计算提示条位置 */
  function chipPlacement(point, width, viewport) {
    if (!chip) {
      return { dx: 0, dy: 0, flipped: false, bottom: false };
    }
    return chip.placeChip(point, width, viewport);
  }

  return {
    REST_LEFT: REST_LEFT,
    REST_BOTTOM: REST_BOTTOM,
    restPoint: restPoint,
    clampPoint: clampPoint,
    createState: createState,
    applyInput: applyInput,
    chipPlacement: chipPlacement,
  };
});
