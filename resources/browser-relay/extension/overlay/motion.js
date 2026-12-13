// info 浮层动效：指针移动的路径规划与逐帧播放
// info 规划为纯函数便于单测，播放使用 requestAnimationFrame 并尊重减少动效偏好
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.overlay = root.YunaRelay.overlay || {};
  root.YunaRelay.overlay.motion = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function (root) {
  'use strict';

  /** 指针移动的规划常数：时长、侧向弧、轻微过冲与随速度倾斜 */
  var TRIP = {
    baseMs: 80,
    perBitMs: 70,
    targetPx: 24,
    minMs: 140,
    maxMs: 380,
    snapPx: 0.5,
    arc: 0.1,
    arcMaxPx: 30,
    elbow: { x: 0.6, y: 0.8 },
    overshoot: 0.03,
    overshootMaxPx: 4,
    mainEnds: 0.8,
    fixStarts: 0.66,
    steps: 16,
    leanDeg: 9,
    leanAtPxPerMs: 1.8,
  };

  /** 最小冲击缓动：两端速度与加速度为零，超出 0..1 时钳制 */
  function minimumJerk(s) {
    if (s <= 0) return 0;
    if (s >= 1) return 1;
    return s * s * s * (10 - 15 * s + 6 * s * s);
  }

  /** 计算一次移动的时长（毫秒），短于吸附阈值返回 0 */
  function tripDuration(distance) {
    if (distance < TRIP.snapPx) return 0;
    var ms = TRIP.baseMs + TRIP.perBitMs * Math.log2(1 + distance / TRIP.targetPx);
    return Math.round(Math.max(TRIP.minMs, Math.min(TRIP.maxMs, ms)));
  }

  /** 计算每一步箭头的倾角，两端为零 */
  function leanAngles(points, durationMs) {
    var last = points.length - 1;
    var stepMs = durationMs / last;
    var angles = [];
    for (var i = 0; i <= last; i++) {
      if (i === 0 || i === last) {
        angles.push(0);
        continue;
      }
      var before = points[i - 1];
      var after = points[i + 1];
      var speed = ((after.x - before.x - (after.y - before.y)) * Math.SQRT1_2) / (2 * stepMs);
      angles.push(TRIP.leanDeg * Math.tanh(speed / TRIP.leanAtPxPerMs));
    }
    return angles;
  }

  /** 规划从起点到终点的路径：侧向弧线、轻微过冲后回正 */
  function planTrip(from, to) {
    var dx = to.x - from.x;
    var dy = to.y - from.y;
    var distance = Math.hypot(dx, dy);
    var durationMs = tripDuration(distance);
    if (durationMs === 0) {
      return { durationMs: durationMs, points: [{ x: to.x, y: to.y }], leanDeg: [0] };
    }
    var overshoot = Math.min(TRIP.overshoot * distance, TRIP.overshootMaxPx);
    var side = dx * TRIP.elbow.y - dy * TRIP.elbow.x > 0 ? -1 : 1;
    var arc = side * Math.min(TRIP.arc * distance, TRIP.arcMaxPx);
    var points = [];
    for (var i = 0; i <= TRIP.steps; i++) {
      var s = i / TRIP.steps;
      var correction = overshoot * minimumJerk((s - TRIP.fixStarts) / (1 - TRIP.fixStarts));
      var along = ((distance + overshoot) * minimumJerk(s / TRIP.mainEnds) - correction) / distance;
      var across = (arc * Math.sin(Math.PI * Math.max(0, Math.min(1, along)))) / distance;
      points.push({ x: from.x + dx * along - dy * across, y: from.y + dy * along + dx * across });
    }
    points[TRIP.steps] = { x: to.x, y: to.y };
    return { durationMs: durationMs, points: points, leanDeg: leanAngles(points, durationMs) };
  }

  /** 取移动过程中某时刻的位置 */
  function tripPointAt(trip, elapsedMs) {
    var last = trip.points.length - 1;
    if (trip.durationMs === 0 || elapsedMs >= trip.durationMs) return trip.points[last];
    var position = (Math.max(0, elapsedMs) / trip.durationMs) * last;
    var index = Math.floor(position);
    var t = position - index;
    var a = trip.points[index];
    var b = trip.points[index + 1] || a;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  /** 取移动过程中某时刻的倾角 */
  function tripLeanAt(trip, elapsedMs) {
    var last = trip.leanDeg.length - 1;
    if (last <= 0 || trip.durationMs === 0 || elapsedMs >= trip.durationMs) return trip.leanDeg[last] || 0;
    var position = (Math.max(0, elapsedMs) / trip.durationMs) * last;
    var index = Math.floor(position);
    var t = position - index;
    var a = trip.leanDeg[index];
    var b = trip.leanDeg[index + 1] !== undefined ? trip.leanDeg[index + 1] : a;
    return a + (b - a) * t;
  }

  /** 是否应当跳过动效：减少动效偏好或页面不可见 */
  function skipMotion() {
    if (root.document && root.document.hidden) return true;
    if (typeof root.matchMedia !== 'function') return false;
    try {
      return root.matchMedia('(prefers-reduced-motion: reduce)').matches === true;
    } catch (error) {
      return false;
    }
  }

  /** 逐帧执行器：进度 0..1 交给回调，尊重减少动效 */
  function animate(options) {
    var settings = options || {};
    var durationMs = typeof settings.durationMs === 'number' && settings.durationMs > 0 ? settings.durationMs : 0;
    var onFrame = typeof settings.onFrame === 'function' ? settings.onFrame : function () {};
    var onDone = typeof settings.onDone === 'function' ? settings.onDone : function () {};
    var active = true;
    if (durationMs === 0 || skipMotion() || typeof root.requestAnimationFrame !== 'function') {
      onFrame(1);
      onDone();
      return { cancel: function () {} };
    }
    var start = null;
    var handle = 0;
    function step(timestamp) {
      if (!active) return;
      if (start === null) start = timestamp;
      var progress = Math.min(1, (timestamp - start) / durationMs);
      onFrame(progress);
      if (progress >= 1) {
        onDone();
        return;
      }
      handle = root.requestAnimationFrame(step);
    }
    handle = root.requestAnimationFrame(step);
    return {
      cancel: function () {
        active = false;
        if (typeof root.cancelAnimationFrame === 'function') root.cancelAnimationFrame(handle);
      },
    };
  }

  /** 播放一次指针移动，逐帧回调位置与倾角 */
  function animateTrip(from, to, options) {
    var settings = options || {};
    var onFrame = typeof settings.onFrame === 'function' ? settings.onFrame : function () {};
    var onDone = typeof settings.onDone === 'function' ? settings.onDone : function () {};
    var plan = planTrip(from, to);
    if (plan.durationMs === 0 || skipMotion()) {
      onFrame({ x: to.x, y: to.y }, 0);
      onDone();
      return { cancel: function () {}, plan: plan };
    }
    var run = animate({
      durationMs: plan.durationMs,
      onFrame: function (progress) {
        var elapsed = progress * plan.durationMs;
        onFrame(tripPointAt(plan, elapsed), tripLeanAt(plan, elapsed));
      },
      onDone: onDone,
    });
    return { cancel: run.cancel, plan: plan };
  }

  return {
    TRIP: TRIP,
    minimumJerk: minimumJerk,
    tripDuration: tripDuration,
    planTrip: planTrip,
    tripPointAt: tripPointAt,
    tripLeanAt: tripLeanAt,
    skipMotion: skipMotion,
    animate: animate,
    animateTrip: animateTrip,
  };
});
