(function (global) {
  'use strict';

  var TOKEN_KEY = 'yuna.headless.token';
  var token = '';

  /**
   * 读取本地保存的访问令牌
   * @returns 令牌字符串
   */
  function readStoredToken() {
    try {
      return global.localStorage.getItem(TOKEN_KEY) || '';
    } catch (_error) {
      return '';
    }
  }

  /**
   * 保存访问令牌
   * @param value 令牌
   */
  function storeToken(value) {
    try {
      if (value) {
        global.localStorage.setItem(TOKEN_KEY, value);
      } else {
        global.localStorage.removeItem(TOKEN_KEY);
      }
    } catch (_error) {
      return;
    }
  }

  /**
   * 设置当前访问令牌
   * @param value 令牌
   */
  function setToken(value) {
    token = (value || '').trim();
    storeToken(token);
  }

  /**
   * 读取当前访问令牌
   * @returns 令牌字符串
   */
  function getToken() {
    return token;
  }

  /**
   * 发送 JSON API 请求
   * @param path 请求路径
   * @param options 请求选项
   * @returns 解析后的 JSON
   */
  async function request(path, options) {
    var requestOptions = options || {};
    var headers = Object.assign(
      { 'Content-Type': 'application/json' },
      requestOptions.headers || {},
    );
    if (token) {
      headers.Authorization = 'Bearer ' + token;
    }
    var response = await global.fetch(path, {
      method: requestOptions.method || 'GET',
      headers: headers,
      body: requestOptions.body,
      credentials: 'same-origin',
    });
    var text = await response.text();
    var payload = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch (_error) {
        throw new Error('服务返回了非法响应');
      }
    }
    if (!response.ok) {
      var message =
        (payload && payload.error && payload.error.message) ||
        '请求失败（' + response.status + '）';
      var error = new Error(message);
      error.status = response.status;
      error.code = payload && payload.error && payload.error.code;
      throw error;
    }
    return payload;
  }

  /**
   * 对路径参数编码
   * @param value 原始值
   * @returns 编码后的路径片段
   */
  function encodePath(value) {
    return encodeURIComponent(value);
  }

  /** 读取公开认证状态 */
  function authStatus() {
    return request('/api/auth/status');
  }

  /** 读取可用登录方式 */
  function authProviders() {
    return request('/api/auth/providers');
  }

  /** 读取当前身份 */
  function authSession() {
    return request('/api/auth/session');
  }

  /** 使用 LDAP 登录 */
  function loginLdap(username, password) {
    return request('/api/auth/ldap/login', {
      method: 'POST',
      body: JSON.stringify({ username: username, password: password }),
    });
  }

  /** 退出当前会话 */
  function logout() {
    return request('/api/auth/logout', { method: 'POST' });
  }

  global.YunaApi = {
    request: request,
    setToken: setToken,
    getToken: getToken,
    readStoredToken: readStoredToken,
    encodePath: encodePath,
    authStatus: authStatus,
    authProviders: authProviders,
    authSession: authSession,
    loginLdap: loginLdap,
    logout: logout,
  };
})(window);
