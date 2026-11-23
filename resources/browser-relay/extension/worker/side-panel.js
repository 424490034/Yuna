// info 侧边栏入口：工具栏图标与快捷键打开或切换当前窗口侧边栏
// info 旧版浏览器不支持关闭时只执行打开
(function (root) {
  'use strict';

  /** 切换侧边栏的命令名 */
  var TOGGLE_COMMAND = 'toggle-side-panel';

  /**
   * 在窗口打开侧边栏
   * @param {number} windowId 窗口 id
   */
  function open(windowId) {
    if (!chrome.sidePanel || typeof chrome.sidePanel.open !== 'function') {
      return;
    }
    chrome.sidePanel.open({ windowId: windowId }).catch(function (error) {
      console.error('打开侧边栏失败:', error);
    });
  }

  /**
   * 安装侧边栏入口
   * @param {{isOpen?: function(number):boolean}} options 选项
   */
  function installSidePanelEntry(options) {
    if (!chrome.sidePanel) {
      return;
    }
    var isOpen =
      options && typeof options.isOpen === 'function'
        ? options.isOpen
        : function () {
            return false;
          };
    chrome.sidePanel
      .setPanelBehavior({ openPanelOnActionClick: true })
      .catch(function (error) {
        console.error('设置侧边栏行为失败:', error);
      });
    chrome.action.onClicked.addListener(function (tab) {
      if (tab && typeof tab.windowId === 'number') {
        open(tab.windowId);
      }
    });
    chrome.commands.onCommand.addListener(function (command) {
      if (command !== TOGGLE_COMMAND) {
        return;
      }
      chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(function (tabs) {
        var tab = tabs[0];
        if (tab && typeof tab.windowId === 'number') {
          if (isOpen(tab.windowId) && typeof chrome.sidePanel.close === 'function') {
            chrome.sidePanel.close({ windowId: tab.windowId }).catch(function () {});
            return;
          }
          open(tab.windowId);
        }
      });
    });
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.sidePanel = {
    TOGGLE_COMMAND: TOGGLE_COMMAND,
    open: open,
    installSidePanelEntry: installSidePanelEntry,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
