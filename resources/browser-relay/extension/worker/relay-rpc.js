// info 浏览器中继扩展 RPC 执行：调试器附加/分离/命令、标签创建关闭与标签组、下载配对查询
// info 每个 RPC 直接映射到 Chrome 扩展 API，失败原样返回给 relay
(function (root) {
  'use strict';

  var tabsApi = root.YunaRelay.tabs;
  // info 调试器附加共享：同一标签的重复 attach/detach 按计数复用与延迟分离
  var attachments = root.YunaRelay.attachments;
  // info 下载配对：findDownload 按 guid 等待浏览器下载项
  var downloads = root.YunaRelay.relayEvents.downloads;
  // info 外部扩展帧清空：调试器被其它扩展帧拒绝时清空后重试
  var foreignFrames = root.YunaRelay.foreignFrames;
  // info 调试器归属探测：避免接管其它调试器的附加
  var ownership = root.YunaRelay.debuggerOwnership;

  /** findDownload 等待下载项的超时（毫秒） */
  var FIND_DOWNLOAD_TIMEOUT_MS = 30000;

  /**
   * 在需要时把请求包裹为外部扩展帧清空重试
   * @param {number} tabId 标签 id
   * @param {boolean} clearForeignFrames 是否清空外部扩展帧
   * @param {function():Promise<*>} request 请求
   * @returns {function():Promise<*>} 可执行请求
   */
  function wrapForeignFrames(tabId, clearForeignFrames, request) {
    if (!clearForeignFrames) {
      return request;
    }
    return function () {
      return foreignFrames.pastForeignFrames(tabId, request);
    };
  }

  /**
   * 查询某个 guid 对应的下载项
   * @param {object} request RPC 请求
   * @returns {Promise<object|null>} 下载文件名与状态
   */
  async function findDownload(request) {
    if (typeof request.guid !== 'string' || request.guid.length === 0) {
      throw new Error('findDownload 缺少 guid');
    }
    // info 先允许发起页连续下载多个文件，避免浏览器弹出多文件下载提示
    var tabId = downloads.tabIdForGuid(request.guid);
    if (typeof tabId === 'number') {
      try {
        var snapshot = await tabsApi.getTabSnapshot(tabId);
        if (snapshot && typeof snapshot.url === 'string' && snapshot.url.length > 0) {
          await root.YunaRelay.downloadPairing.allowAutomaticDownloads(snapshot.url).catch(function () {});
        }
      } catch (error) {
        // 标签可能已关闭，继续等待下载项
      }
    }
    try {
      var record = await downloads.wait({ guid: request.guid, timeoutMs: FIND_DOWNLOAD_TIMEOUT_MS });
      return { filename: record.savePath || record.filename, state: record.state };
    } catch (error) {
      return null;
    }
  }

  /**
   * 执行一条 relay RPC
   * @param {object} request RPC 请求
   * @returns {Promise<unknown>} 执行结果
   */
  async function runRelayRpc(request) {
    switch (request.op) {
      case 'attach': {
        var attachable = await ownership.isAttachableByUs(request.tabId);
        if (!attachable) {
          throw new Error('目标标签已被其它调试器附加，无法接管');
        }
        var attach = function () {
          return chrome.debugger.attach({ tabId: request.tabId }, '1.3');
        };
        await attachments.attachTab(
          request.tabId,
          wrapForeignFrames(request.tabId, request.clearForeignFrames === true, attach),
        );
        return {};
      }
      case 'detach':
        await attachments.detachTab(request.tabId, function () {
          return chrome.debugger.detach({ tabId: request.tabId });
        });
        return {};
      case 'send': {
        var target = request.sessionId
          ? { tabId: request.tabId, sessionId: request.sessionId }
          : { tabId: request.tabId };
        var send = function () {
          return chrome.debugger.sendCommand(target, request.method, request.params);
        };
        return await wrapForeignFrames(request.tabId, request.clearForeignFrames === true, send)();
      }
      case 'createTab': {
        var snapshot = await tabsApi.createTab(request.url, request.active !== false);
        return { tab: snapshot };
      }
      case 'removeTab':
        await tabsApi.removeTab(request.tabId);
        return {};
      case 'activateTab':
        await tabsApi.focusTab(request.tabId);
        return {};
      case 'group':
        return await tabsApi.groupTabs(request.tabIds, request.title, request.color);
      case 'ungroup':
        await tabsApi.ungroupTabs(request.tabIds);
        return {};
      case 'findDownload':
        return await findDownload(request);
      case 'overlay':
        await root.YunaRelay.overlayHost.command(request.tabId, { omp: 'overlay', op: request.action });
        return {};
      case 'selectOptions':
        return await root.YunaRelay.selectOptions.run(chrome, request);
      case 'pageShot':
        return await root.YunaRelay.pageShot.capturePageShot(chrome, request);
      default:
        throw new Error('不支持的 RPC: ' + String(request.op));
    }
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.relayRpc = {
    runRelayRpc: runRelayRpc,
    findDownload: findDownload,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
