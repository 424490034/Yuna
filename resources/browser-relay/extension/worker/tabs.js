// info 浏览器中继扩展标签操作：快照归一化、创建/关闭/激活与标签组维护
// info 所有标签快照都使用统一结构，供 relay 直接消费
(function (root) {
  'use strict';

  var protocol = root.YunaRelay.protocol;

  /** 记录标签在加入中继组前的分组，用于恢复 */
  var previousGroups = new Map();

  /** 读取标签地址 */
  function readUrl(tab) {
    if (typeof tab.url === 'string' && tab.url.length > 0) {
      return tab.url;
    }
    if (typeof tab.pendingUrl === 'string' && tab.pendingUrl.length > 0) {
      return tab.pendingUrl;
    }
    return '';
  }

  /** 归一化 Chrome 标签对象 */
  function normalizeTab(tab) {
    if (!protocol.isRecord(tab) || typeof tab.id !== 'number') {
      return null;
    }
    return {
      tabId: tab.id,
      url: readUrl(tab),
      title: typeof tab.title === 'string' ? tab.title : '',
      active: tab.active === true,
      discarded: tab.discarded === true,
      windowId: typeof tab.windowId === 'number' ? tab.windowId : -1,
      pinned: tab.pinned === true,
      groupId: typeof tab.groupId === 'number' ? tab.groupId : -1,
    };
  }

  /** 读取单个标签快照 */
  async function getTabSnapshot(tabId) {
    var tab = await chrome.tabs.get(tabId);
    var snapshot = normalizeTab(tab);
    if (!snapshot) {
      throw new Error('标签缺少 id');
    }
    return snapshot;
  }

  /** 读取全部标签快照 */
  async function listTabSnapshots() {
    var tabs = await chrome.tabs.query({});
    var snapshots = [];
    for (var index = 0; index < tabs.length; index += 1) {
      var snapshot = normalizeTab(tabs[index]);
      if (snapshot) {
        snapshots.push(snapshot);
      }
    }
    return snapshots;
  }

  /** 创建标签 */
  async function createTab(url, active) {
    var tab = await chrome.tabs.create({ url: url, active: active !== false });
    var snapshot = normalizeTab(tab);
    if (!snapshot) {
      throw new Error('新建标签缺少 id');
    }
    return snapshot;
  }

  /** 关闭标签 */
  async function removeTab(tabId) {
    await chrome.tabs.remove(tabId);
  }

  /** 激活标签所在窗口并选中标签 */
  async function focusTab(tabId) {
    var tab = await chrome.tabs.update(tabId, { active: true });
    if (tab && typeof tab.windowId === 'number') {
      await chrome.windows.update(tab.windowId, { focused: true });
    }
  }

  /** 加入中继标签组并记录原分组 */
  async function groupTabs(tabIds, title, color, groupId) {
    var ids = (tabIds || []).filter(function (id) {
      return Number.isInteger(id);
    });
    if (ids.length === 0) {
      return { groupId: -1 };
    }
    for (var index = 0; index < ids.length; index += 1) {
      var tabId = ids[index];
      if (!previousGroups.has(tabId)) {
        var tab = await chrome.tabs.get(tabId).catch(function () {
          return null;
        });
        previousGroups.set(tabId, tab && typeof tab.groupId === 'number' ? tab.groupId : -1);
      }
    }
    var existingGroupId = Number.isInteger(groupId) && groupId >= 0 ? groupId : -1;
    if (existingGroupId >= 0) {
      await chrome.tabs.group({ tabIds: ids, groupId: existingGroupId });
      return { groupId: existingGroupId };
    }
    var createdGroupId = await chrome.tabs.group({ tabIds: ids });
    await chrome.tabGroups.update(createdGroupId, {
      title: typeof title === 'string' ? title : 'Yuna',
      color: typeof color === 'string' ? color : 'cyan',
    });
    return { groupId: createdGroupId };
  }

  /** 恢复标签原分组 */
  async function ungroupTabs(tabIds) {
    var ids = (tabIds || []).filter(function (id) {
      return Number.isInteger(id);
    });
    if (ids.length === 0) {
      return;
    }
    var restore = [];
    var remove = [];
    for (var index = 0; index < ids.length; index += 1) {
      var tabId = ids[index];
      var previous = previousGroups.get(tabId);
      previousGroups.delete(tabId);
      if (typeof previous === 'number' && previous >= 0) {
        var tab = await chrome.tabs.get(tabId).catch(function () {
          return null;
        });
        if (tab && tab.groupId === -1) {
          restore.push(tabId);
        }
      } else {
        remove.push(tabId);
      }
    }
    if (remove.length > 0) {
      await chrome.tabs.ungroup(remove).catch(function () {});
    }
    for (var restoreIndex = 0; restoreIndex < restore.length; restoreIndex += 1) {
      var restoreId = restore[restoreIndex];
      var target = previousGroups.get(restoreId);
      if (typeof target === 'number' && target >= 0) {
        await chrome.tabs.group({ tabIds: [restoreId], groupId: target }).catch(function () {});
      }
    }
  }

  /** 读取已附加调试器的标签 id */
  async function getAttachedTabIds() {
    if (!chrome.debugger || typeof chrome.debugger.getTargets !== 'function') {
      return [];
    }
    var targets = await chrome.debugger.getTargets();
    var result = [];
    for (var index = 0; index < targets.length; index += 1) {
      var target = targets[index];
      if (target && target.attached === true && typeof target.tabId === 'number') {
        result.push(target.tabId);
      }
    }
    return result;
  }

  /** 安装标签事件转发 */
  function installTabEvents(emit) {
    chrome.tabs.onCreated.addListener(function (tab) {
      var snapshot = normalizeTab(tab);
      if (snapshot) {
        emit({ t: 'tabCreated', tab: snapshot });
      }
    });
    chrome.tabs.onUpdated.addListener(function (_tabId, _changeInfo, tab) {
      var snapshot = normalizeTab(tab);
      if (snapshot) {
        emit({ t: 'tabUpdated', tab: snapshot });
      }
    });
    chrome.tabs.onActivated.addListener(function (activeInfo) {
      chrome.tabs
        .get(activeInfo.tabId)
        .then(function (tab) {
          var snapshot = normalizeTab(tab);
          if (snapshot) {
            emit({ t: 'tabUpdated', tab: snapshot });
          }
        })
        .catch(function () {});
    });
    chrome.tabs.onRemoved.addListener(function (tabId) {
      previousGroups.delete(tabId);
      emit({ t: 'tabRemoved', tabId: tabId });
    });
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.tabs = {
    normalizeTab: normalizeTab,
    getTabSnapshot: getTabSnapshot,
    listTabSnapshots: listTabSnapshots,
    createTab: createTab,
    removeTab: removeTab,
    focusTab: focusTab,
    groupTabs: groupTabs,
    ungroupTabs: ungroupTabs,
    getAttachedTabIds: getAttachedTabIds,
    installTabEvents: installTabEvents,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
