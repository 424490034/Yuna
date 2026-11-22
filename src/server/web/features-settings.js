(function (global) {
  'use strict';

  var ctx = null;
  var ui = null;
  var elements = null;

  /**
   * 设置按钮忙碌状态
   * @param button 按钮
   * @param busy 是否忙碌
   * @param busyText 忙碌文本
   */
  function setButtonBusy(button, busy, busyText) {
    if (!button) {
      return;
    }
    if (busy) {
      button.dataset.idleText = button.textContent;
      button.disabled = true;
      button.textContent = busyText || '处理中';
      return;
    }
    button.disabled = false;
    if (button.dataset.idleText) {
      button.textContent = button.dataset.idleText;
      delete button.dataset.idleText;
    }
  }

  /**
   * 渲染键值状态列表
   * @param container 容器
   * @param rows 行数据
   */
  function renderStatusRows(container, rows) {
    container.textContent = '';
    rows.forEach(function (row) {
      var line = ui.el('div', 'status-line');
      line.appendChild(ui.el('span', 'status-line__label', row.label));
      line.appendChild(ui.el('span', 'status-line__value', row.value));
      container.appendChild(line);
    });
  }

  /**
   * 按行拆分多行输入
   * @param value 原始文本
   * @returns 去空后的条目
   */
  function splitLines(value) {
    return String(value || '')
      .split('\n')
      .map(function (line) {
        return line.trim();
      })
      .filter(function (line) {
        return line.length > 0;
      });
  }

  /**
   * 加载代理与 Tracker 设置
   * @param options 加载选项
   */
  async function loadSettings(options) {
    var config = options || {};
    if (!config.silent) {
      ui.clearError(elements.settingsError);
    }
    try {
      var payload = await ctx.api.request('/api/settings');
      var settings = payload && payload.settings ? payload.settings : {};
      elements.proxyUrl.value = settings.proxyUrl || '';
      elements.proxyUsername.value = settings.proxyUsername || '';
      elements.proxyPassword.value = '';
      elements.proxyPassword.placeholder = settings.proxyPasswordConfigured
        ? '留空保持不变'
        : '可留空';
      elements.proxyPasswordHint.textContent = settings.proxyPasswordConfigured
        ? '已配置密码；留空保持不变，填写新值覆盖'
        : '可留空；用户名留空会清除代理认证';
      elements.trackerSource.value = settings.sourceUrl || '';
      elements.trackers.value = Array.isArray(settings.trackers)
        ? settings.trackers.join('\n')
        : '';
      elements.trackerBlacklist.value = Array.isArray(settings.blacklist)
        ? settings.blacklist.join('\n')
        : '';
      elements.trackerProbeEnabled.checked = settings.probeEnabled !== false;
      elements.trackerAutoSyncHours.value =
        settings.autoSyncHours === undefined
          ? '0'
          : String(settings.autoSyncHours);
      elements.trackerMinSuccessRate.value =
        settings.minSuccessRate === undefined
          ? '0.5'
          : String(settings.minSuccessRate);
      applySpeedSettings(settings.speedLimit);
      applyNatSettings(settings.nat);
      applyGeoipSettings(settings.geoip);
      applyTuningSettings(settings.tuning);
    } catch (error) {
      ctx.reportError(error, elements.settingsError, '加载设置失败');
    }
  }

  /**
   * 将 NAT 设置填充到表单
   * @param settings NAT 设置
   */
  function applyNatSettings(settings) {
    if (!settings) {
      return;
    }
    elements.natEnabled.checked = Boolean(settings.enabled);
    elements.natPreferredProtocol.value = settings.preferredProtocol || 'auto';
    elements.natMappingTtl.value =
      settings.mappingTtl === undefined ? '' : String(settings.mappingTtl);
    elements.natGateway.value = settings.gateway || '';
    elements.natRemapOnChange.checked = Boolean(settings.remapOnNetworkChange);
    elements.natStunServers.value = Array.isArray(settings.stunServers)
      ? settings.stunServers.join('\n')
      : '';
    elements.natTypeDetection.checked = Boolean(
      settings.natTypeDetectionEnabled,
    );
    elements.natPortCheck.checked = Boolean(
      settings.portReachabilityCheckEnabled,
    );
    elements.natPortCheckerEndpoints.value = Array.isArray(
      settings.portCheckerEndpoints,
    )
      ? settings.portCheckerEndpoints.join('\n')
      : '';
    elements.natAutoDiagnostic.checked = Boolean(settings.autoDiagnostic);
    elements.natDiagnosticInterval.value =
      settings.diagnosticIntervalSec === undefined
        ? ''
        : String(settings.diagnosticIntervalSec);
  }

  /**
   * 读取 NAT 表单内容
   * @returns NAT 设置补丁
   */
  function collectNatSettings() {
    return {
      enabled: elements.natEnabled.checked,
      preferredProtocol: elements.natPreferredProtocol.value,
      mappingTtl: Number(elements.natMappingTtl.value),
      gateway: elements.natGateway.value.trim(),
      remapOnNetworkChange: elements.natRemapOnChange.checked,
      stunServers: splitLines(elements.natStunServers.value),
      natTypeDetectionEnabled: elements.natTypeDetection.checked,
      portReachabilityCheckEnabled: elements.natPortCheck.checked,
      portCheckerEndpoints: splitLines(elements.natPortCheckerEndpoints.value),
      autoDiagnostic: elements.natAutoDiagnostic.checked,
      diagnosticIntervalSec: Number(elements.natDiagnosticInterval.value),
    };
  }

  /**
   * 保存 NAT 设置
   * @param event 表单事件
   */
  async function saveNatSettings(event) {
    event.preventDefault();
    ui.clearError(elements.natSettingsError);
    setButtonBusy(elements.natSettingsSave, true, '保存中');
    try {
      var payload = await ctx.api.request('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ nat: collectNatSettings() }),
      });
      var saved = payload && payload.settings ? payload.settings : null;
      if (saved && saved.nat) {
        applyNatSettings(saved.nat);
      }
      await loadNat({ silent: true });
      ctx.notify('NAT 设置已保存');
    } catch (error) {
      ctx.reportError(error, elements.natSettingsError, '保存 NAT 设置失败');
    } finally {
      setButtonBusy(elements.natSettingsSave, false);
    }
  }

  /**
   * 将 GeoIP 设置填充到表单
   * @param settings GeoIP 设置
   */
  function applyGeoipSettings(settings) {
    if (!settings) {
      return;
    }
    elements.geoipEnabled.checked = Boolean(settings.enabled);
    elements.geoipSource.value = settings.source || 'ip-location-db';
    elements.geoipCustomUrl.value = settings.customUrl || '';
    elements.geoipAutoUpdate.checked = Boolean(settings.autoUpdate);
    elements.geoipAutoUpdateInterval.value =
      settings.autoUpdateIntervalDays === undefined
        ? ''
        : String(settings.autoUpdateIntervalDays);
    elements.geoipAllowRemoteLookup.checked = Boolean(
      settings.allowRemoteLookup,
    );
  }

  /**
   * 读取 GeoIP 表单内容
   * @returns GeoIP 设置补丁
   */
  function collectGeoipSettings() {
    return {
      enabled: elements.geoipEnabled.checked,
      source: elements.geoipSource.value,
      customUrl: elements.geoipCustomUrl.value.trim(),
      autoUpdate: elements.geoipAutoUpdate.checked,
      autoUpdateIntervalDays: Number(elements.geoipAutoUpdateInterval.value),
      allowRemoteLookup: elements.geoipAllowRemoteLookup.checked,
    };
  }

  /**
   * 保存 GeoIP 设置
   * @param event 表单事件
   */
  async function saveGeoipSettings(event) {
    event.preventDefault();
    ui.clearError(elements.geoipSettingsError);
    setButtonBusy(elements.geoipSettingsSave, true, '保存中');
    try {
      var payload = await ctx.api.request('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({ geoip: collectGeoipSettings() }),
      });
      var saved = payload && payload.settings ? payload.settings : null;
      if (saved && saved.geoip) {
        applyGeoipSettings(saved.geoip);
      }
      await loadGeoip({ silent: true });
      ctx.notify('GeoIP 设置已保存');
    } catch (error) {
      ctx.reportError(error, elements.geoipSettingsError, '保存 GeoIP 设置失败');
    } finally {
      setButtonBusy(elements.geoipSettingsSave, false);
    }
  }

  /**
   * 将限速设置填充到表单
   * @param settings 限速设置
   */
  function applySpeedSettings(settings) {
    if (!settings) {
      return;
    }
    elements.speedBaseDownload.value = String(
      ui.bytesToMegabytes(settings.base && settings.base.download),
    );
    elements.speedBaseUpload.value = String(
      ui.bytesToMegabytes(settings.base && settings.base.upload),
    );
    elements.speedAltDownload.value = String(
      ui.bytesToMegabytes(settings.alt && settings.alt.download),
    );
    elements.speedAltUpload.value = String(
      ui.bytesToMegabytes(settings.alt && settings.alt.upload),
    );
    elements.speedTurtle.value = settings.turtle || 'off';
  }

  /** 调优字段展示名称 */
  var TUNING_FIELD_LABELS = {
    maxConcurrentDownloads: '最大并发下载数',
    split: '单任务分段数',
    maxConnectionPerServer: '每服务器最大连接数',
    minSplitSize: '最小分段大小',
    diskCache: '磁盘缓存',
    fileAllocation: '文件分配模式',
    btMaxPeers: 'BT 单任务最大节点数',
    btRequestPeerSpeedLimit: '请求节点速度阈值',
    seedRatio: '做种比例',
    seedTime: '做种时长',
    maxOverallDownloadLimit: '全局下载限速基线',
    maxOverallUploadLimit: '全局上传限速基线',
  };

  /** 调优表单默认值，空输入时回退 */
  var TUNING_FORM_DEFAULTS = {
    maxConcurrentDownloads: 5,
    split: 5,
    maxConnectionPerServer: 1,
    minSplitSizeMib: 20,
    diskCacheMib: 16,
    fileAllocation: 'prealloc',
    btMaxPeers: 55,
    btRequestPeerSpeedLimitKib: 50,
    seedRatio: 1,
    seedTime: 0,
  };

  /**
   * 读取数字输入，空值时回退默认
   * @param input 输入框
   * @param fallback 默认值
   * @returns 数字
   */
  function readNumber(input, fallback) {
    if (!input || input.value === '') {
      return fallback;
    }
    var value = Number(input.value);
    return Number.isFinite(value) ? value : fallback;
  }

  /**
   * 字节转换为 KiB 数值
   * @param value 字节数
   * @returns KiB 数值
   */
  function bytesToKibibytes(value) {
    var number = Number(value);
    if (!Number.isFinite(number) || number <= 0) {
      return 0;
    }
    return Math.round((number / 1024) * 100) / 100;
  }

  /**
   * 将调优设置填充到表单
   * @param settings 调优设置
   */
  function applyTuningSettings(settings) {
    if (!settings) {
      return;
    }
    elements.tuningMaxConcurrentDownloads.value = String(
      settings.maxConcurrentDownloads,
    );
    elements.tuningSplit.value = String(settings.split);
    elements.tuningMaxConnectionPerServer.value = String(
      settings.maxConnectionPerServer,
    );
    elements.tuningMinSplitSizeMib.value = String(
      ui.bytesToMegabytes(settings.minSplitSize),
    );
    elements.tuningDiskCacheMib.value = String(
      ui.bytesToMegabytes(settings.diskCache),
    );
    elements.tuningFileAllocation.value =
      settings.fileAllocation || 'prealloc';
    elements.tuningBtMaxPeers.value = String(settings.btMaxPeers);
    elements.tuningBtRequestPeerSpeedLimitKib.value = String(
      bytesToKibibytes(settings.btRequestPeerSpeedLimit),
    );
    elements.tuningSeedRatio.value = String(settings.seedRatio);
    elements.tuningSeedTime.value = String(settings.seedTime);
    elements.tuningMaxOverallDownloadLimitMib.value = String(
      ui.bytesToMegabytes(settings.maxOverallDownloadLimit),
    );
    elements.tuningMaxOverallUploadLimitMib.value = String(
      ui.bytesToMegabytes(settings.maxOverallUploadLimit),
    );
  }

  /**
   * 读取调优表单内容
   * @returns 调优设置补丁
   */
  function collectTuning() {
    return {
      maxConcurrentDownloads: readNumber(
        elements.tuningMaxConcurrentDownloads,
        TUNING_FORM_DEFAULTS.maxConcurrentDownloads,
      ),
      split: readNumber(elements.tuningSplit, TUNING_FORM_DEFAULTS.split),
      maxConnectionPerServer: readNumber(
        elements.tuningMaxConnectionPerServer,
        TUNING_FORM_DEFAULTS.maxConnectionPerServer,
      ),
      minSplitSize: ui.megabytesToBytes(
        readNumber(
          elements.tuningMinSplitSizeMib,
          TUNING_FORM_DEFAULTS.minSplitSizeMib,
        ),
      ),
      diskCache: ui.megabytesToBytes(
        readNumber(
          elements.tuningDiskCacheMib,
          TUNING_FORM_DEFAULTS.diskCacheMib,
        ),
      ),
      fileAllocation:
        elements.tuningFileAllocation.value ||
        TUNING_FORM_DEFAULTS.fileAllocation,
      btMaxPeers: readNumber(
        elements.tuningBtMaxPeers,
        TUNING_FORM_DEFAULTS.btMaxPeers,
      ),
      btRequestPeerSpeedLimit: Math.round(
        readNumber(
          elements.tuningBtRequestPeerSpeedLimitKib,
          TUNING_FORM_DEFAULTS.btRequestPeerSpeedLimitKib,
        ) * 1024,
      ),
      seedRatio: readNumber(
        elements.tuningSeedRatio,
        TUNING_FORM_DEFAULTS.seedRatio,
      ),
      seedTime: readNumber(
        elements.tuningSeedTime,
        TUNING_FORM_DEFAULTS.seedTime,
      ),
      maxOverallDownloadLimit: ui.megabytesToBytes(
        readNumber(elements.tuningMaxOverallDownloadLimitMib, 0),
      ),
      maxOverallUploadLimit: ui.megabytesToBytes(
        readNumber(elements.tuningMaxOverallUploadLimitMib, 0),
      ),
    };
  }

  /**
   * 保存调优设置
   * @param event 表单事件
   */
  async function saveTuning(event) {
    event.preventDefault();
    ui.clearError(elements.tuningError);
    setButtonBusy(elements.tuningSave, true, '保存中');
    try {
      var payload = await ctx.api.request('/api/settings/tuning', {
        method: 'PUT',
        body: JSON.stringify({ tuning: collectTuning() }),
      });
      var saved = payload && payload.settings ? payload.settings : null;
      if (saved && saved.tuning) {
        applyTuningSettings(saved.tuning);
      }
      await loadTuningRecommendation({ silent: true });
      ctx.notify('调优参数已保存');
    } catch (error) {
      ctx.reportError(error, elements.tuningError, '保存调优参数失败');
    } finally {
      setButtonBusy(elements.tuningSave, false);
    }
  }

  /**
   * 格式化调优字段值
   * @param field 字段名
   * @param value 字段值
   * @returns 展示文本
   */
  function formatTuningValue(field, value) {
    if (
      field === 'minSplitSize' ||
      field === 'diskCache' ||
      field === 'maxOverallDownloadLimit' ||
      field === 'maxOverallUploadLimit'
    ) {
      return ui.bytesToMegabytes(value) + ' MiB';
    }
    if (field === 'btRequestPeerSpeedLimit') {
      return bytesToKibibytes(value) + ' KiB/s';
    }
    return String(value);
  }

  /**
   * 格式化磁盘字节数
   * @param value 字节数
   * @returns 展示文本
   */
  function formatDiskBytes(value) {
    var bytes = Number(value);
    if (!Number.isFinite(bytes) || bytes < 0) {
      return '未知';
    }
    if (bytes >= 1024 * 1024 * 1024) {
      return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GiB';
    }
    return ui.bytesToMegabytes(bytes) + ' MiB';
  }

  /**
   * 渲染磁盘空间信息
   * @param disk 磁盘空间快照
   */
  function renderTuningDisk(disk) {
    if (!elements.tuningDisk) {
      return;
    }
    if (!disk || !Number.isFinite(Number(disk.totalBytes))) {
      elements.tuningDisk.textContent = '磁盘探测不可用';
      elements.tuningDisk.hidden = false;
      return;
    }
    var ratio = Number(disk.freeRatio);
    var percent = Number.isFinite(ratio) ? Math.round(ratio * 100) : 0;
    elements.tuningDisk.textContent =
      '下载目录：' +
      (disk.path || '未知') +
      ' · 剩余 ' +
      formatDiskBytes(disk.freeBytes) +
      ' / 共 ' +
      formatDiskBytes(disk.totalBytes) +
      '（' +
      percent +
      '%）';
    elements.tuningDisk.hidden = false;
  }

  /**
   * 渲染调优建议
   * @param payload 建议响应
   */
  function renderTuningRecommendation(payload) {
    renderTuningDisk(payload ? payload.disk : null);
    var recommendations =
      payload && Array.isArray(payload.recommendations)
        ? payload.recommendations
        : [];
    elements.tuningRecommendation.textContent = '';
    elements.tuningRecommendationEmpty.hidden = recommendations.length > 0;
    recommendations.forEach(function (recommendation) {
      if (!recommendation || !recommendation.field) {
        return;
      }
      var item = ui.el('li', 'recommendation-item');
      var body = ui.el('div', 'recommendation-item__body');
      var label =
        TUNING_FIELD_LABELS[recommendation.field] || recommendation.field;
      body.appendChild(
        ui.el(
          'span',
          'recommendation-item__title',
          label +
            '：' +
            formatTuningValue(
              recommendation.field,
              recommendation.currentValue,
            ) +
            ' → ' +
            formatTuningValue(
              recommendation.field,
              recommendation.recommendedValue,
            ),
        ),
      );
      body.appendChild(
        ui.el(
          'span',
          'recommendation-item__reason',
          recommendation.reason || '',
        ),
      );
      var actions = ui.el('div', 'recommendation-item__actions');
      var applyButton = ui.el('button', 'button--ghost button--sm', '应用');
      applyButton.type = 'button';
      applyButton.addEventListener('click', function () {
        applyTuningRecommendation(recommendation, applyButton);
      });
      actions.appendChild(applyButton);
      item.appendChild(body);
      item.appendChild(actions);
      elements.tuningRecommendation.appendChild(item);
    });
  }

  /**
   * 应用单条调优建议
   * @param recommendation 建议
   * @param button 触发按钮
   */
  async function applyTuningRecommendation(recommendation, button) {
    ui.clearError(elements.tuningRecommendationError);
    setButtonBusy(button, true, '应用中');
    try {
      var patch = {};
      patch[recommendation.field] = recommendation.recommendedValue;
      var payload = await ctx.api.request('/api/settings/tuning', {
        method: 'PUT',
        body: JSON.stringify({ tuning: patch }),
      });
      if (payload && payload.settings && payload.settings.tuning) {
        applyTuningSettings(payload.settings.tuning);
      }
      await loadTuningRecommendation({ silent: true });
      ctx.notify('调优建议已应用');
    } catch (error) {
      ctx.reportError(
        error,
        elements.tuningRecommendationError,
        '应用调优建议失败',
      );
    } finally {
      setButtonBusy(button, false);
    }
  }

  /**
   * 加载调优建议
   * @param options 加载选项
   */
  async function loadTuningRecommendation(options) {
    var config = options || {};
    if (!config.silent) {
      ui.clearError(elements.tuningRecommendationError);
    }
    try {
      var payload = await ctx.api.request(
        '/api/settings/tuning/recommendation',
      );
      if (payload && payload.tuning) {
        applyTuningSettings(payload.tuning);
      }
      renderTuningRecommendation(payload || {});
    } catch (error) {
      ctx.reportError(
        error,
        elements.tuningRecommendationError,
        '加载调优建议失败',
      );
    }
  }

  /**
   * 保存代理与 Tracker 设置
   * @param event 表单事件
   */
  async function saveSettings(event) {
    event.preventDefault();
    ui.clearError(elements.settingsError);
    var trackers = splitLines(elements.trackers.value);
    var blacklist = splitLines(elements.trackerBlacklist.value);
    var payload = {
      proxyUrl: elements.proxyUrl.value.trim(),
      proxyUsername: elements.proxyUsername.value.trim(),
      trackers: trackers,
      blacklist: blacklist,
      sourceUrl: elements.trackerSource.value.trim(),
      probeEnabled: elements.trackerProbeEnabled.checked,
      autoSyncHours: Number(elements.trackerAutoSyncHours.value || 0),
      minSuccessRate: Number(elements.trackerMinSuccessRate.value || 0.5),
    };
    var proxyPassword = elements.proxyPassword.value;
    if (proxyPassword) {
      payload.proxyPassword = proxyPassword;
    }
    setButtonBusy(elements.saveSettings, true, '应用中');
    try {
      await ctx.api.request('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      await loadSettings({ silent: true });
      ctx.notify('网络设置已应用');
    } catch (error) {
      ctx.reportError(error, elements.settingsError, '应用网络设置失败');
    } finally {
      setButtonBusy(elements.saveSettings, false);
    }
  }

  /**
   * 从订阅同步 Tracker
   */
  async function syncTrackers() {
    ui.clearError(elements.settingsError);
    var url = elements.trackerSource.value.trim();
    if (!url) {
      ui.showError(elements.settingsError, '请填写 Tracker 订阅地址');
      return;
    }
    setButtonBusy(elements.syncTrackers, true, '同步中');
    try {
      await ctx.api.request('/api/trackers/sync', {
        method: 'POST',
        body: JSON.stringify({ url: url }),
      });
      await ctx.api.request('/api/trackers/settings', {
        method: 'PUT',
        body: JSON.stringify({ sourceUrl: url }),
      });
      await loadSettings({ silent: true });
      ctx.notify('Tracker 已同步并应用');
    } catch (error) {
      ctx.reportError(error, elements.settingsError, '同步 Tracker 失败');
    } finally {
      setButtonBusy(elements.syncTrackers, false);
    }
  }

  /**
   * 加载限速状态
   * @param options 加载选项
   */
  async function loadSpeedLimit(options) {
    var config = options || {};
    if (!config.silent) {
      ui.clearError(elements.speedError);
    }
    try {
      var payload = await ctx.api.request('/api/speed-limit');
      var state = payload && payload.state ? payload.state : null;
      if (!state) {
        elements.speedStatus.textContent = '暂无限速状态';
        return;
      }
      applySpeedSettings(state.settings);
      elements.speedStatus.textContent =
        '当前生效：下载 ' +
        ui.formatSpeed(state.effective.download) +
        '，上传 ' +
        ui.formatSpeed(state.effective.upload) +
        ' · 原因 ' +
        state.activeReason +
        (state.scheduleActive ? ' · 日程生效中' : '');
    } catch (error) {
      if (error.status === 404) {
        elements.speedStatus.textContent = '限速接口未启用';
        return;
      }
      ctx.reportError(error, elements.speedError, '加载限速状态失败');
    }
  }

  /**
   * 保存限速设置
   * @param event 表单事件
   */
  async function saveSpeedLimit(event) {
    event.preventDefault();
    ui.clearError(elements.speedError);
    setButtonBusy(elements.speedSave, true, '保存中');
    try {
      await ctx.api.request('/api/speed-limit', {
        method: 'PUT',
        body: JSON.stringify({
          base: {
            download: ui.megabytesToBytes(elements.speedBaseDownload.value),
            upload: ui.megabytesToBytes(elements.speedBaseUpload.value),
          },
          alt: {
            download: ui.megabytesToBytes(elements.speedAltDownload.value),
            upload: ui.megabytesToBytes(elements.speedAltUpload.value),
          },
          turtle: elements.speedTurtle.value,
        }),
      });
      await loadSpeedLimit({ silent: true });
      ctx.notify('限速设置已保存');
    } catch (error) {
      ctx.reportError(error, elements.speedError, '保存限速设置失败');
    } finally {
      setButtonBusy(elements.speedSave, false);
    }
  }

  /**
   * 强制重新应用限速
   */
  async function applySpeedLimit() {
    ui.clearError(elements.speedError);
    setButtonBusy(elements.speedApply, true, '应用中');
    try {
      await ctx.api.request('/api/speed-limit/apply', { method: 'POST' });
      await loadSpeedLimit({ silent: true });
      ctx.notify('限速已重新下发');
    } catch (error) {
      ctx.reportError(error, elements.speedError, '应用限速失败');
    } finally {
      setButtonBusy(elements.speedApply, false);
    }
  }

  /**
   * 加载 NAT 状态
   * @param options 加载选项
   */
  async function loadNat(options) {
    var config = options || {};
    if (!config.silent) {
      ui.clearError(elements.natError);
    }
    try {
      var payload = await ctx.api.request('/api/nat/status');
      var status = payload && payload.status ? payload.status : null;
      if (!status) {
        elements.natStatus.textContent = '暂无 NAT 状态';
        return;
      }
      var mappings = status.mapping && status.mapping.mappings
        ? Object.keys(status.mapping.mappings)
            .map(function (port) {
              return port + '：' + (status.mapping.mappings[port] ? '已映射' : '未映射');
            })
            .join('，')
        : '无';
      renderStatusRows(elements.natStatus, [
        {
          label: '端口映射',
          value: status.settings.enabled ? '已启用' : '未启用',
        },
        { label: '首选协议', value: status.settings.preferredProtocol },
        {
          label: '引擎端口',
          value:
            'BT ' +
            status.engine.btPort +
            ' / DHT ' +
            status.engine.dhtPort +
            (status.engine.engineRunning ? '（运行中）' : '（未运行）'),
        },
        {
          label: '映射客户端',
          value: status.mapping.clientActive ? '已激活' : '未激活',
        },
        { label: '端口状态', value: mappings },
        { label: '诊断阶段', value: status.phase },
        {
          label: '最后错误',
          value: status.mapping.lastError || '无',
        },
      ]);
    } catch (error) {
      if (error.status === 404) {
        elements.natStatus.textContent = 'NAT 诊断接口未启用';
        return;
      }
      ctx.reportError(error, elements.natError, '加载 NAT 状态失败');
    }
  }

  /**
   * 执行 NAT 操作
   * @param button 触发按钮
   * @param path 接口路径
   * @param message 成功提示
   */
  async function runNatAction(button, path, message) {
    ui.clearError(elements.natError);
    setButtonBusy(button, true);
    try {
      await ctx.api.request(path, { method: 'POST' });
      await loadNat({ silent: true });
      ctx.notify(message);
    } catch (error) {
      ctx.reportError(error, elements.natError, 'NAT 操作失败');
    } finally {
      setButtonBusy(button, false);
    }
  }

  /**
   * 查看 NAT 诊断快照
   * @param format 展示格式
   */
  async function showNatDiagnostics(format) {
    ui.clearError(elements.natError);
    try {
      var payload = await ctx.api.request(
        format === 'export'
          ? '/api/nat/diagnostics/export'
          : '/api/nat/diagnostics',
      );
      ctx.dialogs.openJson(
        format === 'export' ? 'NAT 诊断导出' : 'NAT 诊断快照',
        payload,
      );
    } catch (error) {
      ctx.reportError(error, elements.natError, '读取 NAT 诊断失败');
    }
  }

  /**
   * 加载 GeoIP 状态
   * @param options 加载选项
   */
  async function loadGeoip(options) {
    var config = options || {};
    if (!config.silent) {
      ui.clearError(elements.geoipError);
    }
    try {
      var payload = await ctx.api.request('/api/geoip/status');
      var status = payload && payload.status ? payload.status : null;
      if (!status) {
        elements.geoipStatus.textContent = '暂无 GeoIP 状态';
        return;
      }
      renderStatusRows(elements.geoipStatus, [
        { label: 'GeoIP', value: status.enabled ? '已启用' : '未启用' },
        {
          label: '数据库',
          value: status.hasDatabase
            ? status.loaded
              ? '已加载'
              : '存在但未加载'
            : '未安装',
        },
        { label: '数据源', value: status.source || '未知' },
        { label: '条目数量', value: String(status.entryCount || 0) },
        { label: '数据库版本', value: status.databaseVersion || '未知' },
        { label: '最近更新', value: ui.formatTime(status.lastUpdatedAt) },
        {
          label: '下载状态',
          value: status.isDownloading ? '更新中' : '空闲',
        },
        { label: '最后错误', value: status.lastError || '无' },
      ]);
    } catch (error) {
      if (error.status === 404) {
        elements.geoipStatus.textContent = 'GeoIP 接口未启用';
        return;
      }
      ctx.reportError(error, elements.geoipError, '加载 GeoIP 状态失败');
    }
  }

  /**
   * 执行 GeoIP 操作
   * @param button 触发按钮
   * @param path 接口路径
   * @param message 成功提示
   */
  async function runGeoipAction(button, path, message) {
    ui.clearError(elements.geoipError);
    setButtonBusy(button, true);
    try {
      await ctx.api.request(path, { method: 'POST' });
      await loadGeoip({ silent: true });
      ctx.notify(message);
    } catch (error) {
      ctx.reportError(error, elements.geoipError, 'GeoIP 操作失败');
    } finally {
      setButtonBusy(button, false);
    }
  }

  /**
   * 查询 IP 归属
   * @param event 表单事件
   */
  async function lookupGeoip(event) {
    event.preventDefault();
    ui.clearError(elements.geoipError);
    var ip = elements.geoipIp.value.trim();
    if (!ip) {
      ui.showError(elements.geoipError, '请填写 IP 地址');
      return;
    }
    setButtonBusy(elements.geoipLookup, true, '查询中');
    try {
      var payload = await ctx.api.request('/api/geoip/lookup', {
        method: 'POST',
        body: JSON.stringify({ ip: ip }),
      });
      elements.geoipResult.textContent = JSON.stringify(payload, null, 2);
      elements.geoipResult.hidden = false;
    } catch (error) {
      ctx.reportError(error, elements.geoipError, 'GeoIP 查询失败');
    } finally {
      setButtonBusy(elements.geoipLookup, false);
    }
  }

  /**
   * 渲染待审批设备
   * @param requests 请求列表
   */
  function renderPairing(requests) {
    elements.pairList.textContent = '';
    elements.pairEmpty.textContent = '暂无待审批设备';
    elements.pairEmpty.hidden = requests.length > 0;
    requests.forEach(function (request) {
      var item = ui.el('li', 'pair-item');
      var body = ui.el('div', 'pair-item__body');
      body.appendChild(ui.el('span', 'pair-item__code', request.userCode));
      body.appendChild(
        ui.el(
          'span',
          'pair-item__meta',
          request.clientName +
            ' · ' +
            new Date(request.createdAt).toLocaleString() +
            ' 过期',
        ),
      );
      var actionsNode = ui.el('div', 'pair-item__actions');
      var approve = ui.el('button', 'button--sm', '批准');
      approve.type = 'button';
      approve.addEventListener('click', function () {
        decidePair(request.requestId, true, approve);
      });
      var deny = ui.el('button', 'button--ghost button--sm', '拒绝');
      deny.type = 'button';
      deny.addEventListener('click', function () {
        decidePair(request.requestId, false, deny);
      });
      actionsNode.appendChild(approve);
      actionsNode.appendChild(deny);
      item.appendChild(body);
      item.appendChild(actionsNode);
      elements.pairList.appendChild(item);
    });
  }

  /**
   * 处理设备配对审批
   * @param requestId 请求 ID
   * @param approve 是否批准
   * @param button 触发按钮
   */
  async function decidePair(requestId, approve, button) {
    ui.clearError(elements.pairError);
    elements.pairStatus.hidden = true;
    setButtonBusy(button, true);
    try {
      await ctx.api.request('/api/auth/pair/approve', {
        method: 'POST',
        body: JSON.stringify({ requestId: requestId, approve: approve }),
      });
      elements.pairStatus.textContent = approve ? '设备已批准' : '设备已拒绝';
      elements.pairStatus.hidden = false;
      await loadPairing();
    } catch (error) {
      ctx.reportError(error, elements.pairError, '配对审批失败');
    } finally {
      setButtonBusy(button, false);
    }
  }

  /**
   * 加载待审批设备
   */
  async function loadPairing() {
    ui.clearError(elements.pairError);
    try {
      var payload = await ctx.api.request('/api/auth/pair/pending');
      var requests = payload && Array.isArray(payload.requests) ? payload.requests : [];
      renderPairing(requests);
    } catch (error) {
      elements.pairList.textContent = '';
      if (error.status === 401) {
        elements.pairEmpty.hidden = false;
        elements.pairEmpty.textContent = '需要访问令牌后才能审批配对';
        return;
      }
      if (error.status === 503) {
        elements.pairEmpty.hidden = false;
        elements.pairEmpty.textContent = '需要先配置操作员令牌';
        return;
      }
      ctx.reportError(error, elements.pairError, '加载待审批设备失败');
    }
  }

  /**
   * 使用操作员令牌登录
   * @param event 表单事件
   */
  async function saveToken(event) {
    event.preventDefault();
    setButtonBusy(elements.tokenSubmit, true, '登录中');
    try {
      await ctx.api.loginOperator(elements.tokenInput.value.trim());
      ctx.notify('操作员会话已建立');
      window.location.reload();
    } catch (error) {
      ctx.notify(error.message || '操作员令牌登录失败');
    } finally {
      setButtonBusy(elements.tokenSubmit, false);
    }
  }

  /**
   * 初始化设置功能
   * @param context 应用上下文
   */
  function init(context) {
    ctx = context;
    ui = context.ui;
    elements = {
      tokenForm: document.getElementById('token-form'),
      tokenInput: document.getElementById('token'),
      tokenSubmit: document.getElementById('token-submit'),
      pairRefresh: document.getElementById('pair-refresh'),
      pairEmpty: document.getElementById('pair-empty'),
      pairList: document.getElementById('pair-list'),
      pairStatus: document.getElementById('pair-status'),
      pairError: document.getElementById('pair-error'),
      settingsForm: document.getElementById('settings-form'),
      proxyUrl: document.getElementById('proxy-url'),
      proxyUsername: document.getElementById('proxy-username'),
      proxyPassword: document.getElementById('proxy-password'),
      proxyPasswordHint: document.getElementById('proxy-password-hint'),
      trackerSource: document.getElementById('tracker-source'),
      trackers: document.getElementById('trackers'),
      trackerBlacklist: document.getElementById('tracker-blacklist'),
      trackerProbeEnabled: document.getElementById('tracker-probe-enabled'),
      trackerAutoSyncHours: document.getElementById('tracker-auto-sync-hours'),
      trackerMinSuccessRate: document.getElementById(
        'tracker-min-success-rate',
      ),
      saveSettings: document.getElementById('save-settings'),
      syncTrackers: document.getElementById('sync-trackers'),
      settingsError: document.getElementById('settings-error'),
      speedForm: document.getElementById('speed-form'),
      speedBaseDownload: document.getElementById('speed-base-download'),
      speedBaseUpload: document.getElementById('speed-base-upload'),
      speedAltDownload: document.getElementById('speed-alt-download'),
      speedAltUpload: document.getElementById('speed-alt-upload'),
      speedTurtle: document.getElementById('speed-turtle'),
      speedSave: document.getElementById('speed-save'),
      speedApply: document.getElementById('speed-apply'),
      speedStatus: document.getElementById('speed-status'),
      speedError: document.getElementById('speed-error'),
      tuningForm: document.getElementById('tuning-form'),
      tuningMaxConcurrentDownloads: document.getElementById(
        'tuning-max-concurrent-downloads',
      ),
      tuningSplit: document.getElementById('tuning-split'),
      tuningMaxConnectionPerServer: document.getElementById(
        'tuning-max-connection-per-server',
      ),
      tuningMinSplitSizeMib: document.getElementById(
        'tuning-min-split-size-mib',
      ),
      tuningDiskCacheMib: document.getElementById('tuning-disk-cache-mib'),
      tuningFileAllocation: document.getElementById(
        'tuning-file-allocation',
      ),
      tuningBtMaxPeers: document.getElementById('tuning-bt-max-peers'),
      tuningBtRequestPeerSpeedLimitKib: document.getElementById(
        'tuning-bt-request-peer-speed-limit-kib',
      ),
      tuningSeedRatio: document.getElementById('tuning-seed-ratio'),
      tuningSeedTime: document.getElementById('tuning-seed-time'),
      tuningMaxOverallDownloadLimitMib: document.getElementById(
        'tuning-max-overall-download-limit-mib',
      ),
      tuningMaxOverallUploadLimitMib: document.getElementById(
        'tuning-max-overall-upload-limit-mib',
      ),
      tuningSave: document.getElementById('tuning-save'),
      tuningError: document.getElementById('tuning-error'),
      tuningDisk: document.getElementById('tuning-disk'),
      tuningRecommendation: document.getElementById('tuning-recommendation'),
      tuningRecommendationEmpty: document.getElementById(
        'tuning-recommendation-empty',
      ),
      tuningRecommendationError: document.getElementById(
        'tuning-recommendation-error',
      ),
      natStatus: document.getElementById('nat-status'),
      natRun: document.getElementById('nat-run'),
      natRemap: document.getElementById('nat-remap'),
      natDiagnostics: document.getElementById('nat-diagnostics'),
      natExport: document.getElementById('nat-export'),
      natError: document.getElementById('nat-error'),
      natSettingsForm: document.getElementById('nat-settings-form'),
      natEnabled: document.getElementById('nat-enabled'),
      natPreferredProtocol: document.getElementById('nat-preferred-protocol'),
      natMappingTtl: document.getElementById('nat-mapping-ttl'),
      natGateway: document.getElementById('nat-gateway'),
      natRemapOnChange: document.getElementById('nat-remap-on-change'),
      natStunServers: document.getElementById('nat-stun-servers'),
      natTypeDetection: document.getElementById('nat-type-detection'),
      natPortCheck: document.getElementById('nat-port-check'),
      natPortCheckerEndpoints: document.getElementById(
        'nat-port-checker-endpoints',
      ),
      natAutoDiagnostic: document.getElementById('nat-auto-diagnostic'),
      natDiagnosticInterval: document.getElementById('nat-diagnostic-interval'),
      natSettingsSave: document.getElementById('nat-settings-save'),
      natSettingsError: document.getElementById('nat-settings-error'),
      geoipStatus: document.getElementById('geoip-status'),
      geoipUpdate: document.getElementById('geoip-update'),
      geoipReload: document.getElementById('geoip-reload'),
      geoipSettingsForm: document.getElementById('geoip-settings-form'),
      geoipEnabled: document.getElementById('geoip-enabled'),
      geoipSource: document.getElementById('geoip-source'),
      geoipCustomUrl: document.getElementById('geoip-custom-url'),
      geoipAutoUpdate: document.getElementById('geoip-auto-update'),
      geoipAutoUpdateInterval: document.getElementById(
        'geoip-auto-update-interval',
      ),
      geoipAllowRemoteLookup: document.getElementById(
        'geoip-allow-remote-lookup',
      ),
      geoipSettingsSave: document.getElementById('geoip-settings-save'),
      geoipSettingsError: document.getElementById('geoip-settings-error'),
      geoipIp: document.getElementById('geoip-ip'),
      geoipLookup: document.getElementById('geoip-lookup'),
      geoipResult: document.getElementById('geoip-result'),
      geoipError: document.getElementById('geoip-error'),
    };

    elements.tokenForm.addEventListener('submit', saveToken);
    elements.settingsForm.addEventListener('submit', saveSettings);
    elements.syncTrackers.addEventListener('click', syncTrackers);
    elements.speedForm.addEventListener('submit', saveSpeedLimit);
    elements.speedApply.addEventListener('click', applySpeedLimit);
    elements.tuningForm.addEventListener('submit', saveTuning);
    elements.natSettingsForm.addEventListener('submit', saveNatSettings);
    elements.geoipSettingsForm.addEventListener('submit', saveGeoipSettings);
    elements.natRun.addEventListener('click', function () {
      runNatAction(
        elements.natRun,
        '/api/nat/diagnostics/run',
        'NAT 诊断已完成',
      );
    });
    elements.natRemap.addEventListener('click', function () {
      runNatAction(elements.natRemap, '/api/nat/remap', '端口映射已刷新');
    });
    elements.natDiagnostics.addEventListener('click', function () {
      showNatDiagnostics('snapshot');
    });
    elements.natExport.addEventListener('click', function () {
      showNatDiagnostics('export');
    });
    elements.geoipUpdate.addEventListener('click', function () {
      runGeoipAction(elements.geoipUpdate, '/api/geoip/update', 'GeoIP 更新已触发');
    });
    elements.geoipReload.addEventListener('click', function () {
      runGeoipAction(elements.geoipReload, '/api/geoip/reload', 'GeoIP 数据库已重新加载');
    });
    document
      .getElementById('geoip-form')
      .addEventListener('submit', lookupGeoip);
    elements.pairRefresh.addEventListener('click', function () {
      setButtonBusy(elements.pairRefresh, true);
      loadPairing().finally(function () {
        setButtonBusy(elements.pairRefresh, false);
      });
    });
  }

  /**
   * 刷新全部设置与状态
   * @param options 刷新选项
   */
  async function refreshAll(options) {
    await Promise.all([
      loadSettings(options),
      loadSpeedLimit(options),
      loadNat(options),
      loadGeoip(options),
      loadTuningRecommendation(options),
      loadPairing(),
    ]);
  }

  global.YunaFeatures = global.YunaFeatures || {};
  global.YunaFeatures.settings = {
    init: init,
    activate: function () {
      return refreshAll();
    },
    refresh: function () {
      return refreshAll({ silent: true });
    },
  };
})(window);
