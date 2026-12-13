// info 浏览器中继扩展事件转发：调试器事件、下载配对、标签生命周期事件与外部扩展帧上报
// info 事件通过统一 emit 出口发送给 relay，保持消息形状稳定
(function (root) {
  'use strict';

  var tabsApi = root.YunaRelay.tabs;
  // info 附加共享模块负责区分 relay 主动分离与外部原因
  var attachments = root.YunaRelay.attachments;
  // info 下载配对器：页面上报的下载与浏览器下载项在此配对
  var downloads = root.YunaRelay.downloadPairing.createDownloadPairing({});

  /** 需要转发给 relay 的下载变更字段 */
  var FORWARDED_CHANGES = [
    'state',
    'filename',
    'error',
    'danger',
    'mime',
    'totalBytes',
    'fileSize',
    'finalUrl',
    'endTime',
  ];

  /**
   * 把浏览器下载项归一为 relay 可消费的形状
   * @param {object} item 浏览器下载项
   * @returns {object} 归一化下载项
   */
  function relayDownloadItem(item) {
    var output = {
      id: item.id,
      url: item.url,
      finalUrl: item.finalUrl,
      referrer: item.referrer,
      filename: item.filename,
      mime: item.mime,
      totalBytes: item.totalBytes,
      fileSize: item.fileSize,
      bytesReceived: item.bytesReceived,
      state: item.state,
      danger: item.danger,
      startTime: item.startTime,
    };
    if (typeof item.error === 'string') {
      output.error = item.error;
    }
    if (typeof item.endTime === 'string') {
      output.endTime = item.endTime;
    }
    return output;
  }

  /**
   * 安装事件监听
   * @param {function(object):void} emit 事件出口
   */
  function installRelayEvents(emit) {
    chrome.debugger.onEvent.addListener(function (source, method, params) {
      if (!source || typeof source.tabId !== 'number') {
        return;
      }
      // info 页面下载上报先登记，供浏览器下载项创建时配对
      if (
        method === 'Page.downloadWillBegin' &&
        params &&
        typeof params.guid === 'string' &&
        typeof params.url === 'string'
      ) {
        downloads.report({
          guid: params.guid,
          tabId: source.tabId,
          url: params.url,
          suggestedFilename: typeof params.suggestedFilename === 'string' ? params.suggestedFilename : '',
        });
      }
      var message = { t: 'cdpEvent', tabId: source.tabId, method: method };
      if (typeof source.sessionId === 'string') {
        message.sessionId = source.sessionId;
      }
      if (params && typeof params === 'object') {
        message.params = params;
      }
      emit(message);
    });

    if (chrome.downloads && chrome.downloads.onCreated) {
      chrome.downloads.onCreated.addListener(function (item) {
        if (!item || typeof item.id !== 'number') {
          return;
        }
        var record = downloads.created(item);
        var event = { t: 'download', download: relayDownloadItem(item) };
        if (typeof record.tabId === 'number') {
          event.tabId = record.tabId;
        }
        emit(event);
      });
    }

    if (chrome.downloads && chrome.downloads.onChanged) {
      chrome.downloads.onChanged.addListener(function (delta) {
        if (!delta || typeof delta.id !== 'number') {
          return;
        }
        var relevant = FORWARDED_CHANGES.some(function (key) {
          return Object.prototype.hasOwnProperty.call(delta, key);
        });
        if (!relevant) {
          return;
        }
        chrome.downloads.search({ id: delta.id }).then(
          function (items) {
            var item = items && items[0];
            if (!item) {
              return;
            }
            var record = downloads.changed(item);
            var event = { t: 'download', download: relayDownloadItem(item) };
            if (record && typeof record.tabId === 'number') {
              event.tabId = record.tabId;
            }
            emit(event);
          },
          function () {
            // 下载项在查询前已被移除
          },
        );
      });
    }

    // info 外部扩展帧被清空后告知 relay，便于驱动方了解页面变化
    root.YunaRelay.foreignFrames.onForeignFramesHidden(function (tabId, frames) {
      emit({ t: 'framesHidden', tabId: tabId, frames: frames });
    });

    chrome.debugger.onDetach.addListener(function (source, reason) {
      if (!source || typeof source.tabId !== 'number') {
        return;
      }
      emit({
        t: 'detached',
        tabId: source.tabId,
        reason: typeof reason === 'string' ? reason : 'unknown',
        relayInitiated: attachments.attachmentEnded(source.tabId),
      });
    });
    tabsApi.installTabEvents(emit);
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.relayEvents = {
    installRelayEvents: installRelayEvents,
    downloads: downloads,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
