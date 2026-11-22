// info 页面浮层选择遮罩：元素与区域选择的 DOM 交互与结果解析
// info 选择结束后等待两帧再返回，保证截图前遮罩已从画面消失
(function (root) {
  'use strict';

  /**
   * 创建选择层
   * @param {{shadow: ShadowRoot, host: Element}} options 选项
   */
  function createPickerLayer(options) {
    var pickerApi = root.YunaRelay.overlay.picker;
    var shadow = options.shadow;
    var host = options.host;
    var cancelCurrent = null;

    /** 等待若干帧 */
    function afterFrames(count) {
      return new Promise(function (resolve) {
        function tick(left) {
          if (left <= 0) {
            resolve();
            return;
          }
          requestAnimationFrame(function () {
            tick(left - 1);
          });
        }
        tick(count);
      });
    }

    /** 结束选择并清理遮罩 */
    function finish(layer, result, resolve) {
      cancelCurrent = null;
      layer.remove();
      void afterFrames(2).then(function () {
        resolve(result);
      });
    }

    /** 元素选择 */
    function pickElement(layer, resolve) {
      var outline = document.createElement('div');
      outline.className = 'outline';
      var label = document.createElement('div');
      label.className = 'pick-chip';
      layer.appendChild(outline);
      layer.appendChild(label);
      var target = null;
      function refresh(x, y) {
        var found = document.elementsFromPoint(x, y).find(function (element) {
          return element !== host;
        });
        target = found || null;
        if (!target) {
          outline.hidden = true;
          label.hidden = true;
          return;
        }
        var box = target.getBoundingClientRect();
        outline.hidden = false;
        label.hidden = false;
        outline.style.setProperty('transform', 'translate(' + (box.left - 2) + 'px,' + (box.top - 2) + 'px)');
        outline.style.setProperty('width', Math.max(0, box.width + 4) + 'px');
        outline.style.setProperty('height', Math.max(0, box.height + 4) + 'px');
        label.style.setProperty('transform', 'translate(' + Math.max(4, box.left) + 'px,' + Math.max(4, box.top - 24) + 'px)');
        label.textContent = pickerApi.describeElement(target);
      }
      layer.addEventListener('pointermove', function (event) {
        refresh(event.clientX, event.clientY);
      });
      layer.addEventListener('click', function (event) {
        refresh(event.clientX, event.clientY);
        if (!target) {
          return;
        }
        var viewport = { width: window.innerWidth, height: window.innerHeight };
        var rect = pickerApi.rectFromBox(target.getBoundingClientRect(), viewport);
        finish(
          layer,
          pickerApi.selectionResult({
            mode: 'element',
            rect: rect,
            viewport: viewport,
            descriptor: pickerApi.describeElement(target),
          }),
          resolve,
        );
      });
    }

    /** 区域选择 */
    function pickRegion(layer, resolve) {
      var selection = document.createElement('div');
      selection.className = 'sel';
      layer.appendChild(selection);
      var anchor = null;
      function draw(from, to) {
        var viewport = { width: window.innerWidth, height: window.innerHeight };
        var rect = pickerApi.normalizeSelection(from, to, viewport);
        selection.style.setProperty('transform', 'translate(' + rect.x + 'px,' + rect.y + 'px)');
        selection.style.setProperty('width', rect.width + 'px');
        selection.style.setProperty('height', rect.height + 'px');
        return rect;
      }
      layer.addEventListener('pointerdown', function (event) {
        if (event.button !== 0) {
          return;
        }
        event.preventDefault();
        anchor = { x: event.clientX, y: event.clientY };
        draw(anchor, anchor);
      });
      layer.addEventListener('pointermove', function (event) {
        if (anchor) {
          draw(anchor, { x: event.clientX, y: event.clientY });
        }
      });
      layer.addEventListener('pointerup', function (event) {
        if (!anchor) {
          return;
        }
        var viewport = { width: window.innerWidth, height: window.innerHeight };
        var rect = pickerApi.normalizeSelection(anchor, { x: event.clientX, y: event.clientY }, viewport);
        finish(layer, pickerApi.selectionResult({ mode: 'region', rect: rect, viewport: viewport }), resolve);
      });
    }

    /** 取消正在运行的选择 */
    function cancel() {
      if (cancelCurrent) {
        cancelCurrent(null);
      }
    }

    /** 运行一次选择 */
    function pick(mode) {
      cancel();
      return new Promise(function (resolve) {
        var layer = document.createElement('div');
        layer.className = 'scrim';
        var hint = document.createElement('div');
        hint.className = 'hint';
        hint.textContent = mode === 'element' ? '点击要选择的元素，Esc 取消' : '拖拽选择区域，Esc 取消';
        layer.appendChild(hint);
        shadow.appendChild(layer);
        cancelCurrent = function (result) {
          finish(layer, result, resolve);
        };
        window.addEventListener(
          'keydown',
          function (event) {
            if (event.key !== 'Escape') {
              return;
            }
            event.preventDefault();
            cancel();
          },
          { capture: true, once: true },
        );
        layer.addEventListener('contextmenu', function (event) {
          event.preventDefault();
          cancel();
        });
        if (mode === 'element') {
          pickElement(layer, resolve);
        } else {
          pickRegion(layer, resolve);
        }
      });
    }

    return { pick: pick, cancel: cancel };
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.overlay = root.YunaRelay.overlay || {};
  root.YunaRelay.overlay.pickerDom = { createPickerLayer: createPickerLayer };
})(typeof globalThis !== 'undefined' ? globalThis : self);
