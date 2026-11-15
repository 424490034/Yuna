(function (global) {
  'use strict';

  var constants = global.YunaBridgeConstants || {};
  var policy = global.YunaBridgePolicy || {};

  /**
   * 创建带原因的错误
   * @param {string} reason 失败原因
   * @param {string} message 描述
   * @param {number} status HTTP 状态
   * @returns {Error} 错误对象
   */
  function makeError(reason, message, status) {
    var error = new Error(message || reason);
    error.reason = reason;
    error.status = status;
    return error;
  }

  /**
   * 请求本地桥 JSON 接口
   * @param {string} baseUrl 桥地址
   * @param {string} path 路径
   * @param {object} options 选项
   * @returns {Promise<object>} 响应体
   */
  async function requestJson(baseUrl, path, options) {
    var headers = { 'Content-Type': 'application/json' };
    if (options && options.token) {
      headers.Authorization = 'Bearer ' + options.token;
    }
    var response = await fetch(baseUrl + path, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify((options && options.body) || {}),
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(15000),
    });
    var data = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    if (!response.ok) {
      var info = (data && data.error) || {};
      throw makeError(
        info.reason || info.code || 'protocol',
        info.message || '桥接请求失败',
        response.status,
      );
    }
    return data || {};
  }

  /**
   * 探测本地桥端口
   * @param {object} config 配置
   * @returns {Promise<number|null>} 端口
   */
  async function findBridgePort(config) {
    var candidates = [];
    var preferred = Number(config.bridgePort);
    if (policy.isValidPort(preferred)) {
      candidates.push(preferred);
    }
    (constants.ports || []).forEach(function (port) {
      if (candidates.indexOf(port) < 0) {
        candidates.push(port);
      }
    });
    for (var index = 0; index < candidates.length; index += 1) {
      var port = candidates[index];
      try {
        var health = await requestJson(
          'http://127.0.0.1:' + port,
          '/health',
          { body: {} },
        );
        if (health && health.app === 'yuna-download-bridge') {
          return port;
        }
      } catch {
        // 端口不可用时继续尝试
      }
    }
    return null;
  }

  /**
   * 读取桥接健康状态
   * @param {object} config 配置
   * @returns {Promise<object>} 健康状态
   */
  async function fetchHealth(config) {
    var port = await findBridgePort(config);
    if (!port) {
      throw makeError('bridge-unavailable', '未找到本地下载桥');
    }
    return requestJson(
      'http://127.0.0.1:' + port,
      '/health',
      { token: config.token, body: {} },
    );
  }

  /**
   * 等待配对结果
   * @param {string} baseUrl 桥地址
   * @param {object} params 参数
   * @returns {Promise<object>} 配对结果
   */
  async function waitForPair(baseUrl, params) {
    var deadline = Date.now() + (constants.pairingTimeoutMs || 125000);
    while (Date.now() < deadline) {
      await new Promise(function (resolve) {
        setTimeout(resolve, constants.pairingPollMs || 1000);
      });
      var status = await requestJson(baseUrl, '/pair/status', {
        body: {
          pairId: params.pairId,
          browser: params.browser,
          extensionId: params.extensionId,
          installationId: params.installationId,
        },
      });
      if (status.status === 'approved') {
        return status;
      }
      if (status.status === 'denied' || status.status === 'expired' || status.status === 'failed') {
        throw makeError(status.reason || status.status, '配对未通过');
      }
    }
    throw makeError('timeout', '配对超时');
  }

  /**
   * 使用配对码连接本地桥
   * @param {object} options 参数
   * @returns {Promise<object>} 配对结果
   */
  async function pairWithBridge(options) {
    var port = await findBridgePort(options.config);
    if (!port) {
      throw makeError('bridge-unavailable', '未找到本地下载桥');
    }
    var baseUrl = 'http://127.0.0.1:' + port;
    var started = await requestJson(baseUrl, '/pair/start', {
      body: {
        code: options.code,
        browser: options.browser,
        extensionId: options.extensionId,
        installationId: options.installationId,
      },
    });
    var approved = await waitForPair(baseUrl, {
      pairId: started.pairId,
      browser: options.browser,
      extensionId: options.extensionId,
      installationId: options.installationId,
    });
    if (!approved.token) {
      throw makeError('protocol', '配对令牌未下发');
    }
    return {
      bridgePort: port,
      clientId: approved.clientId,
      token: approved.token,
    };
  }

  /**
   * 提交下载到本地桥
   * @param {object} config 配置
   * @param {object} payload 下载数据
   * @returns {Promise<object>} 提交结果
   */
  async function submitDownload(config, payload) {
    return requestLocal(config, '/download/submit', payload);
  }

  /**
   * Send an authenticated request to the local bridge
   * @param {object} config Extension config
   * @param {string} path Route path
   * @param {object} body Request body
   * @returns {Promise<object>} Response body
   */
  async function requestLocal(config, path, body) {
    if (!config.token) {
      throw makeError('invalid-token', 'Extension is not paired');
    }
    var port = Number(config.bridgePort);
    if (!policy.isValidPort(port)) {
      port = await findBridgePort(config);
    }
    if (!port) {
      throw makeError('bridge-unavailable', 'Local bridge is unavailable');
    }
    return requestJson('http://127.0.0.1:' + port, path, {
      token: config.token,
      body: body || {},
    });
  }

  /**
   * List local download tasks
   * @param {object} config Extension config
   * @param {object} params List parameters
   * @returns {Promise<object>} Task list
   */
  function listTasks(config, params) {
    return requestLocal(config, '/tasks/list', params || {});
  }

  /**
   * Pause a local task
   * @param {object} config Extension config
   * @param {string} taskId Task identifier
   * @returns {Promise<object>} Result
   */
  function pauseTask(config, taskId) {
    return requestLocal(config, '/tasks/pause', { taskId: taskId });
  }

  /**
   * Resume a local task
   * @param {object} config Extension config
   * @param {string} taskId Task identifier
   * @returns {Promise<object>} Result
   */
  function resumeTask(config, taskId) {
    return requestLocal(config, '/tasks/resume', { taskId: taskId });
  }

  /**
   * Remove a local task
   * @param {object} config Extension config
   * @param {string} taskId Task identifier
   * @returns {Promise<object>} Result
   */
  function removeTask(config, taskId) {
    return requestLocal(config, '/tasks/remove', { taskId: taskId });
  }

  global.YunaBridgeApi = {
    requestJson: requestJson,
    requestLocal: requestLocal,
    findBridgePort: findBridgePort,
    fetchHealth: fetchHealth,
    pairWithBridge: pairWithBridge,
    submitDownload: submitDownload,
    listTasks: listTasks,
    pauseTask: pauseTask,
    resumeTask: resumeTask,
    removeTask: removeTask,
    makeError: makeError,
  };
})(globalThis);
