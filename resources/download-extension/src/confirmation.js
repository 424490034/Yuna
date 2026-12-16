(function () {
  'use strict';

  var api = globalThis.browser || globalThis.chrome;
  var id = new URLSearchParams(location.search).get('id') || '';
  var draft = null;
  var busy = false;

  /** 查询元素 */
  function byId(elementId) {
    return document.getElementById(elementId);
  }

  /** 发送后台消息 */
  function send(message) {
    if (globalThis.browser) {
      return api.runtime.sendMessage(message);
    }
    return new Promise(function (resolve) {
      api.runtime.sendMessage(message, function (response) {
        resolve(response || { ok: false, reason: 'protocol' });
      });
    });
  }

  /** 显示错误 */
  function showError(message) {
    var element = byId('error');
    element.textContent = message || '';
    element.hidden = !message;
  }

  /** 设置忙碌状态 */
  function setBusy(value) {
    busy = value;
    byId('submit-button').disabled = value;
    byId('browser-button').disabled = value;
    byId('cancel-button').disabled = false;
    byId('submit-button').textContent = value ? '提交中…' : '交给 Yuna';
  }

  /** 渲染草稿 */
  function render() {
    if (!draft) {
      byId('empty').hidden = false;
      byId('confirm-form').hidden = true;
      setTimeout(function () {
        window.close();
      }, 1500);
      return;
    }
    var target = draft.target;
    var media = target.media;
    var isMedia = Boolean(media);
    var nativeCancelled = Boolean(target.nativeDownloadCancelled);
    var mediaInfo = byId('media-info');
    mediaInfo.hidden = !isMedia;
    document.querySelectorAll('.media-hide').forEach(function (element) {
      element.hidden = isMedia;
    });
    if (isMedia) {
      byId('title').textContent = '媒体流下载确认';
      var streamLabel = media.kind === 'dash' ? 'DASH' : 'HLS';
      if (media.playlistType === 'master') {
        streamLabel += ' 主清单';
      } else if (media.playlistType === 'media') {
        streamLabel += ' 媒体清单';
      }
      byId('media-kind').textContent = streamLabel;
      byId('media-source').textContent = target.pageUrl || '-';
      byId('media-url').textContent = target.url;
      byId('media-filename').textContent =
        draft.options.filename || target.suggestedFilename || '-';
      byId('summary').textContent =
        '识别到 ' + streamLabel + ' 媒体流，确认后才会创建下载任务';
      byId('url').hidden = true;
    } else {
      byId('title').textContent = '接管下载';
      byId('url').hidden = false;
      byId('url').textContent = target.url;
      byId('summary').textContent = nativeCancelled
        ? '浏览器原下载已取消，请选择由 Yuna 下载或在浏览器重新下载'
        : target.origin === 'auto'
          ? '浏览器下载仍在进行，交给 Yuna 会创建新任务'
          : '确认下载来源与请求参数';
    }
    byId('filename').value = draft.options.filename || '';
    byId('referer').value = draft.options.referer || '';
    byId('user-agent').value = draft.options.userAgent || '';
    byId('use-browser-cookies').checked = Boolean(
      draft.options.useBrowserCookies,
    );
    byId('cookie').value = draft.options.cookie || '';
    byId('authorization').value = draft.options.authorization || '';
    byId('extra-headers').value = draft.options.extraHeaders || '';
    var magnet = target.url.indexOf('magnet:?') === 0;
    var browserButton = byId('browser-button');
    browserButton.hidden = magnet || isMedia;
    browserButton.textContent = nativeCancelled
      ? '在浏览器下载'
      : '保留浏览器下载';
    var hint = byId('browser-hint');
    hint.hidden = isMedia || !nativeCancelled || magnet;
    hint.textContent = nativeCancelled
      ? '原响应已经取消，选择浏览器会重新发起一次下载；一次性链接可能失效。'
      : '';
    showError(draft.error || '');
    if (draft.phase === 'unknown') {
      byId('submit-button').disabled = true;
      byId('browser-button').disabled = true;
    }
    updateExpiry();
  }

  /** 更新剩余时间 */
  function updateExpiry() {
    if (!draft) {
      return;
    }
    var remaining = Math.max(
      0,
      Math.ceil((draft.expiresAt - Date.now()) / 1000),
    );
    byId('expires').textContent =
      remaining > 0 ? '确认将在 ' + remaining + ' 秒后失效' : '确认已失效';
    if (remaining <= 0) {
      byId('submit-button').disabled = true;
      byId('browser-button').disabled = true;
    }
  }

  /** 关闭窗口 */
  function close() {
    setTimeout(function () {
      window.close();
    }, 100);
  }

  /** 处理决策 */
  async function decide(decision) {
    if (busy) {
      return;
    }
    setBusy(true);
    showError('');
    try {
      var response = await send({
        type: 'confirmation:decide',
        id: id,
        decision: decision,
      });
      if (!response || !response.ok) {
        showError(
          (response && response.message) ||
            '操作失败，请检查连接后重试',
        );
        if (response && response.draft) {
          draft = response.draft;
        }
        setBusy(false);
        return;
      }
      if (response.draft) {
        draft = response.draft;
        render();
      }
      close();
    } catch (error) {
      showError(error instanceof Error ? error.message : '操作失败');
      setBusy(false);
    }
  }

  /** 读取选项 */
  function readOptions() {
    return {
      filename: byId('filename').value,
      referer: byId('referer').value,
      userAgent: byId('user-agent').value,
      extraHeaders: byId('extra-headers').value,
      useBrowserCookies: byId('use-browser-cookies').checked,
      cookie: byId('cookie').value,
      authorization: byId('authorization').value,
    };
  }

  byId('confirm-form').addEventListener('submit', function (event) {
    event.preventDefault();
    void decide({ action: 'submit', options: readOptions() });
  });
  byId('browser-button').addEventListener('click', function () {
    void decide({ action: 'browser' });
  });
  byId('cancel-button').addEventListener('click', function () {
    void decide({ action: 'cancel' });
  });

  async function load() {
    try {
      var response = await send({ type: 'confirmation:get', id: id });
      draft = response && response.draft ? response.draft : null;
      render();
    } catch {
      draft = null;
      render();
    }
  }

  setInterval(function () {
    updateExpiry();
  }, 1000);
  setInterval(function () {
    void send({ type: 'confirmation:heartbeat' }).catch(function () {});
  }, 20000);
  void load();
})();
