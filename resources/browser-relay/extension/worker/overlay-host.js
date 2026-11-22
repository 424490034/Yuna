// info 页面浮层注入管理：按需注入脚本并向指定标签发送命令
// info 先探测已注入状态，只有缺失时才注入，避免重复执行
(function (root) {
  'use strict';

  /** 浮层脚本注入顺序 */
  var OVERLAY_FILES = [
    'overlay/chip.js',
    'overlay/picker.js',
    'overlay/picker-dom.js',
    'overlay/pointer.js',
    'overlay/presence.js',
    'overlay/main.js',
  ];

  /** 教学录制脚本注入顺序 */
  var TEACH_FILES = ['teach/element.js', 'teach/dom.js', 'teach/recorder.js', 'teach/events.js', 'teach/main.js'];

  /** 已注入标签记录，减少探测次数 */
  var injected = { overlay: new Set(), teach: new Set() };

  /**
   * 注入脚本到标签主框架
   * @param {number} tabId 标签 id
   * @param {string[]} files 脚本列表
   */
  async function inject(tabId, files) {
    await chrome.scripting.executeScript({
      target: { tabId: tabId, frameIds: [0] },
      files: files,
    });
  }

  /**
   * 确保脚本已注入
   * @param {number} tabId 标签 id
   * @param {'overlay'|'teach'} kind 类型
   */
  async function ensureInjected(tabId, kind) {
    var files = kind === 'overlay' ? OVERLAY_FILES : TEACH_FILES;
    if (injected[kind].has(tabId)) {
      return;
    }
    try {
      var probe =
        kind === 'overlay'
          ? await chrome.tabs.sendMessage(tabId, { omp: 'overlay', op: 'ping' }, { frameId: 0 })
          : await chrome.tabs.sendMessage(tabId, { omp: 'teach', op: 'ping' }, { frameId: 0 });
      if (probe === true) {
        injected[kind].add(tabId);
        return;
      }
    } catch (error) {
      // 未注入时发送会失败，继续注入
    }
    try {
      await inject(tabId, files);
    } catch (error) {
      throw new Error('无法注入' + (kind === 'overlay' ? '浮层' : '录制脚本') + '：' + String(error && error.message ? error.message : error));
    }
    injected[kind].add(tabId);
  }

  /**
   * 向标签发送浮层命令
   * @param {number} tabId 标签 id
   * @param {object} command 命令
   */
  async function command(tabId, command) {
    await ensureInjected(tabId, 'overlay');
    return await chrome.tabs.sendMessage(tabId, command, { frameId: 0 });
  }

  /**
   * 向标签发送录制命令
   * @param {number} tabId 标签 id
   * @param {object} command 命令
   */
  async function teachCommand(tabId, command) {
    await ensureInjected(tabId, 'teach');
    return await chrome.tabs.sendMessage(tabId, command, { frameId: 0 });
  }

  /** 标签关闭后清理注入记录 */
  function forget(tabId) {
    injected.overlay.delete(tabId);
    injected.teach.delete(tabId);
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.overlayHost = {
    OVERLAY_FILES: OVERLAY_FILES,
    TEACH_FILES: TEACH_FILES,
    ensureInjected: ensureInjected,
    command: command,
    teachCommand: teachCommand,
    forget: forget,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
