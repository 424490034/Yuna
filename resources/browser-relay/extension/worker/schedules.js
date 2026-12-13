// info 浏览器中继扩展定时任务：按本地日历计算下次运行时间并同步 Chrome 闹钟
// info 错过的多次触发合并为一次，计算完成后直接推进到下一次
(function (root) {
  'use strict';

  var ALARM_PREFIX = 'yuna-shortcut:';
  var SHORTCUTS_KEY = 'yuna.shortcuts';

  /** 本地墙钟时间转时间戳 */
  function wallTime(year, month, day, hour, minute) {
    if (year < 0 || year >= 100) {
      return +new Date(year, month, day, hour, minute);
    }
    var date = new Date(year + 400, month, day, hour, minute);
    date.setFullYear(date.getFullYear() - 400);
    return +date;
  }

  /** 计算某月天数 */
  function monthLength(year, month) {
    var end = new Date(0);
    end.setUTCFullYear(year, month + 1, 0);
    return end.getUTCDate();
  }

  /**
   * 计算严格晚于 after 的下一次运行时间
   * @param {object} schedule 计划
   * @param {number} after 起始时间
   * @returns {number|undefined} 下次时间
   */
  function nextRunAt(schedule, after) {
    if (!schedule || typeof schedule.time !== 'string' || !Number.isFinite(after)) {
      return undefined;
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.time)) {
      return undefined;
    }
    var hour = Number(schedule.time.slice(0, 2));
    var minute = Number(schedule.time.slice(3));
    var now = new Date(after);
    var year = now.getFullYear();
    var month = now.getMonth();
    var day = now.getDate();
    var at = function (y, m, d) {
      return wallTime(y, m, d, hour, minute);
    };
    var clamped = function (y, m, d) {
      return at(y, m, Math.min(d, monthLength(y, m)));
    };
    switch (schedule.kind) {
      case 'once': {
        if (typeof schedule.date !== 'string' || !/^\d{4,}-\d{2}-\d{2}$/.test(schedule.date)) {
          return undefined;
        }
        var onceYear = Number(schedule.date.slice(0, -6));
        var onceMonth = Number(schedule.date.slice(-5, -3)) - 1;
        var onceDay = Number(schedule.date.slice(-2));
        if (onceYear < 1 || onceMonth < 0 || onceMonth > 11 || onceDay < 1 || onceDay > monthLength(onceYear, onceMonth)) {
          return undefined;
        }
        var onceAt = at(onceYear, onceMonth, onceDay);
        return onceAt > after ? onceAt : undefined;
      }
      case 'daily': {
        var today = at(year, month, day);
        return today > after ? today : at(year, month, day + 1);
      }
      case 'weekly': {
        var daysAhead = (schedule.weekday - now.getDay() + 7) % 7;
        var weeklyAt = at(year, month, day + daysAhead);
        return weeklyAt > after ? weeklyAt : at(year, month, day + daysAhead + 7);
      }
      case 'monthly': {
        var monthlyAt = clamped(year, month, schedule.day);
        return monthlyAt > after ? monthlyAt : clamped(year, month + 1, schedule.day);
      }
      case 'yearly': {
        var targetMonth = schedule.month - 1;
        var yearlyAt = clamped(year, targetMonth, schedule.day);
        return yearlyAt > after ? yearlyAt : clamped(year + 1, targetMonth, schedule.day);
      }
      default:
        return undefined;
    }
  }

  /**
   * 计算是否到期与下次时间
   * @param {object} schedule 计划
   * @param {number} now 当前时间
   * @param {number} storedAt 已存的下次时间
   */
  function planSchedule(schedule, now, storedAt) {
    return {
      due: typeof storedAt === 'number' && storedAt <= now,
      nextAt: nextRunAt(schedule, now),
    };
  }

  /**
   * 校正快捷方式与闹钟
   * @param {object} ctx 上下文
   * @returns {Promise<{due:object[], changed:boolean}>} 结果
   */
  async function reconcileSchedules(ctx) {
    var shortcuts = await ctx.readShortcuts();
    var now = ctx.now();
    var due = [];
    var desired = new Map();
    var changed = false;
    for (var index = 0; index < shortcuts.length; index += 1) {
      var shortcut = shortcuts[index];
      var plan = shortcut.schedule ? planSchedule(shortcut.schedule, now, shortcut.nextRunAt) : undefined;
      if (plan && plan.due) {
        due.push(shortcut);
      }
      var nextAt = plan ? plan.nextAt : undefined;
      if (typeof nextAt === 'number') {
        desired.set(ALARM_PREFIX + shortcut.id, nextAt);
      }
      if (shortcut.nextRunAt === nextAt) {
        continue;
      }
      changed = true;
      if (typeof nextAt === 'number') {
        shortcut.nextRunAt = nextAt;
      } else {
        delete shortcut.nextRunAt;
      }
    }
    if (changed) {
      await ctx.writeShortcuts(shortcuts);
    }
    var alarms = await ctx.alarms.getAll();
    for (var alarmIndex = 0; alarmIndex < alarms.length; alarmIndex += 1) {
      var alarm = alarms[alarmIndex];
      if (typeof alarm.name !== 'string' || alarm.name.indexOf(ALARM_PREFIX) !== 0) {
        continue;
      }
      var when = desired.get(alarm.name);
      if (typeof when !== 'number') {
        await ctx.alarms.clear(alarm.name);
      } else if (when === alarm.scheduledTime) {
        desired.delete(alarm.name);
      }
    }
    desired.forEach(function (when, name) {
      ctx.alarms.create(name, { when: when }).catch(function () {});
    });
    for (var dueIndex = 0; dueIndex < due.length; dueIndex += 1) {
      ctx.onDue(due[dueIndex]);
    }
    return { due: due, changed: changed };
  }

  /**
   * 安装定时任务事件
   * @param {object} ctx 上下文
   */
  function installSchedules(ctx) {
    chrome.alarms.onAlarm.addListener(function (alarm) {
      if (typeof alarm.name === 'string' && alarm.name.indexOf(ALARM_PREFIX) === 0) {
        reconcileSchedules(ctx).catch(ctx.report);
      }
    });
    chrome.runtime.onStartup.addListener(function () {
      reconcileSchedules(ctx).catch(ctx.report);
    });
    chrome.storage.local.onChanged.addListener(function (changes) {
      if (changes[SHORTCUTS_KEY]) {
        reconcileSchedules(ctx).catch(ctx.report);
      }
    });
    reconcileSchedules(ctx).catch(ctx.report);
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.schedules = {
    ALARM_PREFIX: ALARM_PREFIX,
    SHORTCUTS_KEY: SHORTCUTS_KEY,
    nextRunAt: nextRunAt,
    planSchedule: planSchedule,
    reconcileSchedules: reconcileSchedules,
    installSchedules: installSchedules,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
