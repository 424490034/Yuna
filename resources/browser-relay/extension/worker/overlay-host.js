// info 页面浮层注入管理：按需注入脚本并向指定标签发送命令
// info 先探测已注入状态，只有缺失时才注入，避免重复执行
(function (root) {
  'use strict';

  /** 浮层脚本注入顺序 */
  var OVERLAY_FILES = [
  'overlay/chip.js',
  'overlay/picker.js',
  'overlay/picker-dom.js',
  'overlay/motion.js',
  'overlay/pointer.js',
  'overlay/presence.js',
  'overlay/favicon.js',
  'overlay/main.js',
  ];

  /** 教学录制脚本注入顺序 */
  var TEACH_FILES = ['teach/element.js', 'teach/dom.js', 'teach/recorder.js', 'teach/events.js', 'teach/main.js'];

  /** 已注入标签记录，减少探测次数 */
  var injected = { overlay: new Set(), teach: new Set() };

  /** 扩展无法注入脚本的浏览器内部协议（chrome://、devtools:// 等） */
  var RESTRICTED_SCHEMES = {
    chrome: true,
    'chrome-search': true,
    'chrome-extension': true,
    'moz-extension': true,
    edge: true,
    about: true,
    devtools: true,
    'view-source': true,
    opera: true,
    brave: true,
    vivaldi: true,
  };

  /**
   * 读取 URL 协议头（小写，不含冒号）
   * @param {string} url 页面地址
   * @returns {string} 协议
   */
  function schemeOf(url) {
    if (typeof url !== 'string') {
      return '';
    }
    var match = /^([a-z0-9+.-]+):/i.exec(url);
    return match ? match[1].toLowerCase() : '';
  }

  /**
   * 注入前校验标签页可注入性：内部页面直接给出中文提示，避免暴露 Chrome 原始报错
   * @param {number} tabId 标签 id
   * @param {'overlay'|'teach'} kind 类型
   */
  async function assertInjectable(tabId, kind) {
    var action = kind === 'overlay' ? '操作此页面' : '录制此页面';
    var tab;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch (error) {
      throw new Error('无法' + action + '：标签页已关闭或不可访问');
    }
    var scheme = schemeOf(tab && tab.url);
    if (!scheme || RESTRICTED_SCHEMES[scheme]) {
      var prefix = scheme ? scheme + '://' : '未知页面';
      throw new Error(
        '无法' + action + '：当前页面是浏览器内部页面（' + prefix + '），请切换到普通网页后重试',
      );
    }
  }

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
    await assertInjectable(tabId, kind);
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
