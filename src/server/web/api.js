(function (global) {
  'use strict';

  /**
   * 计算当前页面挂载路径
   * 根路径返回空串，/yuna/ 返回 /yuna
   * @returns 挂载路径
   */
  function basePath() {
    var pathname = (global.location && global.location.pathname) || '/';
    if (pathname === '/' || pathname === '') {
      return '';
    }
    var withoutFile = /\.[^/]+$/.test(pathname)
      ? pathname.replace(/\/[^/]*$/, '')
      : pathname;
    return withoutFile.replace(/\/$/, '');
  }

  /**
   * 为根绝对路径补上挂载前缀
   * @param path 原始路径
   * @returns 可请求路径
   */
  function withBase(path) {
    if (typeof path !== 'string' || path.charAt(0) !== '/') {
      return path;
    }
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) {
      return path;
    }
    return basePath() + path;
  }

  /**
   * 发起 JSON API 请求
   * @param path 请求路径
   * @param options 请求选项
   * @returns 请求结果 JSON
   */
  async function request(path, options) {
    var requestOptions = options || {};
    var headers = Object.assign(
      { 'Content-Type': 'application/json' },
      requestOptions.headers || {},
    );
    var response = await global.fetch(withBase(path), {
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

  /** 使用操作员令牌登录 */
  function loginOperator(token) {
    return request('/api/auth/operator/login', {
      method: 'POST',
      body: JSON.stringify({ token: token }),
    });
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
    basePath: basePath,
    withBase: withBase,
    encodePath: encodePath,
    authStatus: authStatus,
    authProviders: authProviders,
    authSession: authSession,
    loginOperator: loginOperator,
    loginLdap: loginLdap,
    logout: logout,
  };
})(window);
