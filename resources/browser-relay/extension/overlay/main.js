// info 页面浮层主入口：挂载影子根、绘制指针与活动标签、处理元素/区域选择
// info 仅响应后台命令，不主动扫描页面内容
(function () {
  'use strict';

  var scope = typeof globalThis !== 'undefined' ? globalThis : self;
  if (scope.__yunaOverlayInstalled) {
    return;
  }
  scope.__yunaOverlayInstalled = true;

  var pickerApi = scope.YunaRelay.overlay.picker;
  var pointerApi = scope.YunaRelay.overlay.pointer;
  var presenceApi = scope.YunaRelay.overlay.presence;
  var pickerDom = scope.YunaRelay.overlay.pickerDom;
  var motionApi = scope.YunaRelay.overlay.motion;
  var faviconApi = scope.YunaRelay.overlay.favicon;

  var host = document.createElement('div');
  host.id = 'yuna-overlay-host';
  host.setAttribute('aria-hidden', 'false');
  var shadow = host.attachShadow({ mode: 'open' });
  var style = document.createElement('style');
  style.textContent = [
    ':host{all:initial}',
    '.stage{position:fixed;inset:0;pointer-events:none;z-index:2147483647;font:12px system-ui,sans-serif}',
    '.cursor{position:absolute;left:0;top:0;width:26px;height:30px;opacity:0;transition:opacity .2s}',
    '.cursor.on{opacity:1}',
    '.arrow{width:26px;height:30px;fill:#2f6fed;stroke:#fff;stroke-width:1.2;transform-origin:2px 2px}',
    '.chip{position:absolute;left:0;top:0;padding:3px 8px;border-radius:8px;background:#1f2329;color:#fff;opacity:0;white-space:nowrap;transition:opacity .16s ease}',
    '.chip.on{opacity:1}',
    '@media (prefers-reduced-motion:reduce){.chip{transition:none}}',
    '.tag{position:absolute;left:50%;top:0;transform:translateX(-50%);display:none;align-items:center;gap:6px;padding:4px 8px;border-radius:0 0 10px 10px;background:#1f2329;color:#fff}',
    '.tag.on{display:flex}',
    '.tag button,.ask button{pointer-events:auto;border:0;border-radius:6px;background:#2f6fed;color:#fff;padding:2px 6px;cursor:pointer}',
    '.ask{position:absolute;left:50%;top:0;transform:translateX(-50%);display:none;align-items:center;gap:6px;padding:4px 8px;border-radius:0 0 10px 10px;background:#b45309;color:#fff}',
    '.ask.on{display:flex}',
    '.scrim{position:fixed;inset:0;pointer-events:auto;cursor:crosshair;background:rgba(15,23,42,.08)}',
    '.hint{position:absolute;left:50%;bottom:20px;transform:translateX(-50%);padding:4px 10px;border-radius:999px;background:#1f2329;color:#fff;white-space:nowrap}',
    '.outline{position:absolute;border:2px solid #2f6fed;background:rgba(47,111,237,.12);pointer-events:none}',
    '.pick-chip{position:absolute;padding:2px 6px;border-radius:6px;background:#1f2329;color:#fff;pointer-events:none;white-space:nowrap}',
    '.sel{position:absolute;border:1px solid #fff;background:rgba(47,111,237,.18);pointer-events:none}',
  ].join('\n');
  var stage = document.createElement('div');
  stage.className = 'stage';
  var cursor = document.createElement('div');
  cursor.className = 'cursor';
  var arrow = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  arrow.setAttribute('viewBox', '0 0 26 30');
  arrow.setAttribute('class', 'arrow');
  var arrowPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  arrowPath.setAttribute('d', 'M1.5 1.5 L7 28 L12.5 19.5 L20.5 27.5 L24 24 L16 16 L25 13.5 Z');
  arrow.appendChild(arrowPath);
  var chip = document.createElement('div');
  chip.className = 'chip';
  cursor.appendChild(arrow);
  cursor.appendChild(chip);
  var tag = document.createElement('div');
  tag.className = 'tag';
  var tagText = document.createElement('span');
  var stopButton = document.createElement('button');
  stopButton.type = 'button';
  stopButton.textContent = '停止';
  var openButton = document.createElement('button');
  openButton.type = 'button';
  openButton.textContent = '打开';
  tag.appendChild(tagText);
  tag.appendChild(stopButton);
  tag.appendChild(openButton);
  var ask = document.createElement('div');
  ask.className = 'ask';
  var askText = document.createElement('span');
  askText.textContent = '会话等待输入';
  var askOpen = document.createElement('button');
  askOpen.type = 'button';
  askOpen.textContent = '打开';
  ask.appendChild(askText);
  ask.appendChild(askOpen);
  stage.appendChild(cursor);
  stage.appendChild(tag);
  stage.appendChild(ask);
  shadow.appendChild(style);
  shadow.appendChild(stage);

  /** 动作提示条停留时长（毫秒） */
  var CHIP_HOLD_MS = 1000;
  var verbs = { Clicking: '点击', Dragging: '拖拽', Scrolling: '滚动', Typing: '输入', Moving: '移动' };

  var activity = { state: 'idle' };
  var role = 'main';
  var pointer = pointerApi.createState({ width: window.innerWidth, height: window.innerHeight });
  var mounted = false;
  var pickerLayer = pickerDom.createPickerLayer({ shadow: shadow, host: host });
  var favicon = null;
  var travel = null;
  var current = pointer.point;
  var chipTimer = 0;

  /** 发送浮层事件 */
  function emit(op) {
    chrome.runtime.sendMessage({ omp: 'overlay-event', op: op }).catch(function () {});
  }

  /** 挂载浮层 */
  function mount() {
    if (mounted) {
      return;
    }
    mounted = true;
    if (faviconApi && !favicon) {
      favicon = faviconApi.create();
    }
    (document.documentElement || document.body).appendChild(host);
    render();
  }

  /** 卸载浮层 */
  function unmount() {
    pickerLayer.cancel();
    if (travel) {
      travel.cancel();
      travel = null;
    }
    if (chipTimer) {
      window.clearTimeout(chipTimer);
      chipTimer = 0;
    }
    if (favicon) {
      favicon.dispose();
      favicon = null;
    }
    if (host.parentNode) {
      host.parentNode.removeChild(host);
    }
    mounted = false;
  }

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

  /** 绘制存在感 */
  function render() {
    var view = presenceApi.derivePresence(activity, { role: role });
    tag.classList.toggle('on', view.tag);
    ask.classList.toggle('on', view.ask);
    tagText.textContent = view.label === '' ? '会话正在处理' : view.label;
    stopButton.hidden = !view.stop;
    syncFavicon();
    renderPointer();
  }

  /** 主标签工作时显示品牌图标，其余状态还原页面图标 */
  function syncFavicon() {
    if (favicon) {
      favicon.set(activity.state === 'working' && role === 'main');
    }
  }

  /** 绘制指针位置与箭头倾角 */
  function placeCursor(point, lean) {
    cursor.style.setProperty('transform', 'translate(' + point.x.toFixed(2) + 'px,' + point.y.toFixed(2) + 'px)');
    arrow.style.setProperty('transform', 'rotate(' + (typeof lean === 'number' ? lean : 0).toFixed(2) + 'deg)');
    cursor.classList.add('on');
  }

  /** 以动效把指针移动到目标，跳过动效时直接落位 */
  function moveCursor(point) {
    if (travel) {
      travel.cancel();
      travel = null;
    }
    if (!motionApi) {
      current = point;
      placeCursor(point, 0);
      return;
    }
    var from = current || point;
    current = point;
    placeCursor(from, 0);
    travel = motionApi.animateTrip(from, point, {
      onFrame: function (frame, lean) {
        current = frame;
        placeCursor(frame, lean);
      },
      onDone: function () {
        travel = null;
      },
    });
  }

  /** 绘制指针与提示条，并在无新输入后淡出提示条 */
  function renderPointer() {
    var viewport = { width: window.innerWidth, height: window.innerHeight };
    var point = pointer.point;
    moveCursor(point);
    chip.textContent = verbs[pointer.verb] || '移动';
    var placement = pointerApi.chipPlacement(point, chip.offsetWidth || 48, viewport);
    chip.style.setProperty('transform', 'translate(' + placement.dx + 'px,' + placement.dy + 'px)');
    chip.classList.add('on');
    if (chipTimer) {
      window.clearTimeout(chipTimer);
    }
    chipTimer = window.setTimeout(function () {
      chip.classList.remove('on');
      chipTimer = 0;
    }, CHIP_HOLD_MS);
  }

  /** 处理后台命令 */
  function handle(message, _sender, respond) {
    if (!message || message.omp !== 'overlay') {
      return false;
    }
    switch (message.op) {
      case 'ping':
        respond(true);
        return false;
      case 'mount':
        mount();
        respond(true);
        return false;
      case 'unmount':
        unmount();
        respond(true);
        return false;
      case 'hide':
        host.style.setProperty('visibility', 'hidden');
        void afterFrames(2).then(function () {
          respond(true);
        });
        return true;
      case 'show':
        host.style.setProperty('visibility', 'visible');
        respond(true);
        return false;
      case 'input':
        if (message.input) {
          pointer = pointerApi.applyInput(pointer, message.input, {
            width: window.innerWidth,
            height: window.innerHeight,
          });
          renderPointer();
        }
        respond(true);
        return false;
      case 'activity':
        activity = message.activity && typeof message.activity === 'object' ? message.activity : { state: 'idle' };
        role = message.role === 'secondary' ? 'secondary' : 'main';
        render();
        respond(true);
        return false;
      case 'pick':
        pickerLayer.pick(message.mode === 'region' ? 'region' : 'element').then(function (result) {
          respond(result);
        });
        return true;
      case 'cancelPick':
        pickerLayer.cancel();
        respond(true);
        return false;
      case 'stopAck':
        tagText.textContent = presenceApi.stopFeedback(message.delivered);
        respond(true);
        return false;
      default:
        respond(false);
        return false;
    }
  }

  [stopButton, openButton, askOpen].forEach(function (button) {
    button.addEventListener('mousedown', function (event) {
      event.preventDefault();
    });
  });
  stopButton.addEventListener('click', function () {
    emit('stop');
  });
  openButton.addEventListener('click', function () {
    emit('open');
  });
  askOpen.addEventListener('click', function () {
    emit('open');
  });
  chrome.runtime.onMessage.addListener(handle);
  mount();
})();
