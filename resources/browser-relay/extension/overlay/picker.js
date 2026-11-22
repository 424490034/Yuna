// info 页面浮层选择器：元素描述、视口裁剪与拖拽选区结果计算
// info 纯函数，DOM 读取由主入口完成
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.overlay = root.YunaRelay.overlay || {};
  root.YunaRelay.overlay.picker = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  /** 小于该尺寸的拖拽视为点击并截取整屏 */
  var REGION_MIN_PX = 10;

  /**
   * 描述元素的简短标记
   * @param {{localName:string,id?:string,classList?:ArrayLike<string>}} element 元素
   */
  function describeElement(element) {
    if (!element || typeof element.localName !== 'string') {
      return '<unknown>';
    }
    var tag = element.localName;
    if (typeof element.id === 'string' && element.id !== '') {
      return '<' + tag + '#' + element.id + '>';
    }
    var firstClass = element.classList && element.classList.length > 0 ? element.classList[0] : '';
    return firstClass ? '<' + tag + '.' + firstClass + '>' : '<' + tag + '>';
  }

  /**
   * 把矩形裁剪到视口内并取整
   * @param {{x:number,y:number,width:number,height:number}} rect 矩形
   * @param {{width:number,height:number}} size 视口
   */
  function clipToViewport(rect, size) {
    var left = Math.max(0, Math.floor(rect.x));
    var top = Math.max(0, Math.floor(rect.y));
    var right = Math.min(size.width, Math.ceil(rect.x + rect.width));
    var bottom = Math.min(size.height, Math.ceil(rect.y + rect.height));
    return {
      x: left,
      y: top,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top),
    };
  }

  /**
   * 由拖拽起止点得到规范化选区
   * @param {{x:number,y:number}} from 起点
   * @param {{x:number,y:number}} to 终点
   * @param {{width:number,height:number}} viewport 视口
   */
  function normalizeSelection(from, to, viewport) {
    return clipToViewport(
      {
        x: Math.min(from.x, to.x),
        y: Math.min(from.y, to.y),
        width: Math.abs(to.x - from.x),
        height: Math.abs(to.y - from.y),
      },
      viewport,
    );
  }

  /**
   * 生成选择结果：拖拽过小返回整屏
   * @param {{mode:string,rect:object,viewport:object,descriptor?:string}} input 输入
   */
  function selectionResult(input) {
    var mode = input.mode;
    if (mode === 'element') {
      return {
        kind: 'element',
        rect: clipToViewport(input.rect, input.viewport),
        viewport: input.viewport,
        descriptor: typeof input.descriptor === 'string' ? input.descriptor : '<element>',
      };
    }
    var rect = clipToViewport(input.rect, input.viewport);
    if (rect.width < REGION_MIN_PX || rect.height < REGION_MIN_PX) {
      return { kind: 'viewport', viewport: input.viewport };
    }
    return { kind: 'region', rect: rect, viewport: input.viewport };
  }

  /**
   * 元素边界盒转选区
   * @param {{left:number,top:number,width:number,height:number}} box 边界盒
   * @param {{width:number,height:number}} viewport 视口
   */
  function rectFromBox(box, viewport) {
    return clipToViewport({ x: box.left, y: box.top, width: box.width, height: box.height }, viewport);
  }

  return {
    REGION_MIN_PX: REGION_MIN_PX,
    describeElement: describeElement,
    clipToViewport: clipToViewport,
    normalizeSelection: normalizeSelection,
    selectionResult: selectionResult,
    rectFromBox: rectFromBox,
  };
});
