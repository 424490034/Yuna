// info 外部扩展帧清空：标签内存在其它扩展页帧时，调试器会被浏览器拒绝，需把该帧清空并隐藏后重试
// info 仅在 Yuna 驱动的标签上执行；重新导航的帧会再次被清空
(function (root) {
  'use strict';

  /** 浏览器拒绝访问其它扩展帧时的报文 */
  var FOREIGN_FRAME_REFUSAL = /chrome-extension:\/\/ URL of different extension/i;

  /** 每次重试前的等待（毫秒），确保清空后的空文档先提交 */
  var RETRY_DELAYS_MS = [50, 100, 200, 400];

  /** 每个标签进行中的清空操作，避免同一次拒绝风暴重复执行 */
  var sweeps = new Map();

  /** 清空结果上报回调 */
  var reportHidden = function () {};

  /**
   * 等待指定毫秒
   * @param {number} ms 毫秒
   * @returns {Promise<void>} 等待完成
   */
  function delay(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  /**
   * 执行一次清空，同一标签并发调用共享同一个 Promise
   * @param {number} tabId 标签 id
   * @returns {Promise<number>} 发现的外部扩展帧数量
   */
  function sweep(tabId) {
    var pending = sweeps.get(tabId);
    if (!pending) {
      pending = neutralizeForeignFrames(tabId).finally(function () {
        sweeps.delete(tabId);
      });
      sweeps.set(tabId, pending);
    }
    return pending;
  }

  /**
   * 在标签的每个帧里清空并隐藏其它扩展的 iframe/frame
   * @param {number} tabId 标签 id
   * @returns {Promise<number>} 发现的外部扩展帧数量
   */
  async function neutralizeForeignFrames(tabId) {
    var results;
    try {
      results = await chrome.scripting.executeScript({
        target: { tabId: tabId, allFrames: true },
        injectImmediately: true,
        args: [chrome.runtime.id],
        func: function (self) {
          // info 本函数序列化后在页面帧里运行，不能引用模块常量
          var swept = { found: 0, emptied: [] };
          var page = Reflect.get(globalThis, 'document');
          if (!page) {
            return swept;
          }
          var dom = chrome.dom;
          var opaquePage = Reflect.get(globalThis, 'origin') === 'null';

          /**
           * 遍历一个根节点
           * @param {object} rootNode 文档或影子根
           * @returns {void}
           */
          var visit = function (rootNode) {
            var walker = page.createTreeWalker(rootNode, 1);
            for (var element = walker.nextNode(); element; element = walker.nextNode()) {
              var tag = String(element.tagName || '').toUpperCase();
              if (tag === 'IFRAME' || tag === 'FRAME') {
                var src = element.getAttribute('src') || '';
                if (src.indexOf('chrome-extension://') === 0 && src.indexOf('chrome-extension://' + self + '/') !== 0) {
                  var frame = tag === 'FRAME';
                  if (frame || element.getAttribute('srcdoc') === null) {
                    var attribute = frame ? 'src' : 'srcdoc';
                    var blank = frame ? 'about:blank' : '';
                    element.setAttribute(attribute, blank);
                    var sandbox = element.getAttribute('sandbox');
                    var opaque =
                      opaquePage || (sandbox !== null && !/(^|\s)allow-same-origin(\s|$)/i.test(sandbox));
                    var owed = 1;
                    element.addEventListener('load', function () {
                      if (opaque ? owed > 0 : element.contentDocument !== null) {
                        owed = Math.max(0, owed - 1);
                        return;
                      }
                      owed += 1;
                      element.setAttribute(attribute, blank);
                    });
                    swept.emptied.push(src);
                  }
                  element.style.setProperty('display', 'none', 'important');
                  swept.found += 1;
                }
              }
              var shadow = null;
              try {
                shadow = dom.openOrClosedShadowRoot(element);
              } catch (error) {
                // 非 HTML 元素没有影子根
              }
              if (shadow) {
                visit(shadow);
              }
            }
          };

          visit(page);
          return swept;
        },
      });
    } catch (error) {
      // 页面不允许扩展脚本（浏览器商店或其它扩展页）时直接放弃
      return 0;
    }
    var found = 0;
    var srcsByFrame = new Map();
    for (var index = 0; index < results.length; index += 1) {
      var entry = results[index];
      var result = entry ? entry.result : null;
      if (!result) {
        continue;
      }
      found += typeof result.found === 'number' ? result.found : 0;
      if (Array.isArray(result.emptied) && result.emptied.length > 0) {
        srcsByFrame.set(entry.frameId, result.emptied);
      }
    }
    if (srcsByFrame.size > 0) {
      reportEmptied(tabId, srcsByFrame);
    }
    return found;
  }

  /**
   * 上报被清空的帧
   * @param {number} tabId 标签 id
   * @param {Map<number, string[]>} srcsByFrame 各帧被清空的地址
   * @returns {void}
   */
  function reportEmptied(tabId, srcsByFrame) {
    var frames = new Map();
    srcsByFrame.forEach(function (srcs) {
      for (var index = 0; index < srcs.length; index += 1) {
        var src = srcs[index];
        if (typeof src !== 'string' || src.indexOf('chrome-extension://') !== 0) {
          continue;
        }
        var url;
        try {
          url = new URL(src);
        } catch (error) {
          continue;
        }
        var extensionId = url.host;
        if (!/^[a-p]{32}$/.test(extensionId) || extensionId === chrome.runtime.id) {
          continue;
        }
        var framePath = url.pathname.slice(1, 101);
        frames.set(extensionId + '/' + framePath, {
          extensionId: extensionId,
          path: framePath,
        });
      }
    });
    if (frames.size === 0) {
      return;
    }
    var list = [];
    frames.forEach(function (frame) {
      list.push(frame);
    });
    try {
      reportHidden(tabId, list);
    } catch (error) {
      // 上报失败不影响重试
    }
  }

  /**
   * 执行一个调试器请求，遇到其它扩展帧拒绝时清空后重试
   * @param {number} tabId 标签 id
   * @param {function():Promise<*>} request 请求
   * @returns {Promise<*>} 请求结果
   */
  async function pastForeignFrames(tabId, request) {
    var attempt = 0;
    for (;;) {
      try {
        return await request();
      } catch (error) {
        var refused = FOREIGN_FRAME_REFUSAL.test(String(error));
        if (!refused || attempt >= RETRY_DELAYS_MS.length) {
          throw error;
        }
        var found = await sweep(tabId);
        if (found === 0) {
          throw error;
        }
        await delay(RETRY_DELAYS_MS[attempt]);
        attempt += 1;
      }
    }
  }

  /**
   * 注册清空结果上报回调
   * @param {function(number, Array<object>):void} report 回调
   * @returns {void}
   */
  function onForeignFramesHidden(report) {
    if (typeof report === 'function') {
      reportHidden = report;
    }
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.foreignFrames = {
    FOREIGN_FRAME_REFUSAL: FOREIGN_FRAME_REFUSAL,
    RETRY_DELAYS_MS: RETRY_DELAYS_MS,
    pastForeignFrames: pastForeignFrames,
    onForeignFramesHidden: onForeignFramesHidden,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
