(function (global) {
  'use strict';

  /** 主题偏好存储键 */
  var STORAGE_KEY = 'yuna.headless.theme';
  /** 合法主题偏好 */
  var VALID_THEMES = ['system', 'light', 'dark'];
  /** 当前主题偏好 */
  var preference = 'system';
  /** 主题下拉框 */
  var selectNode = null;
  /** 系统主题查询 */
  var mediaQuery = null;

  /**
   * 判断主题偏好是否合法
   * @param value 主题偏好
   * @returns 是否合法
   */
  function isValidTheme(value) {
    return VALID_THEMES.indexOf(value) >= 0;
  }

  /**
   * 读取已保存主题偏好
   * @returns 主题偏好
   */
  function readStoredTheme() {
    try {
      var stored = global.localStorage.getItem(STORAGE_KEY);
      return isValidTheme(stored) ? stored : 'system';
    } catch (_error) {
      return 'system';
    }
  }

  /**
   * 保存主题偏好
   * @param value 主题偏好
   */
  function storeTheme(value) {
    try {
      global.localStorage.setItem(STORAGE_KEY, value);
    } catch (_error) {
      return;
    }
  }

  /**
   * 解析实际生效主题
   * @param value 主题偏好
   * @returns light 或 dark
   */
  function resolveTheme(value) {
    if (value === 'light' || value === 'dark') {
      return value;
    }
    if (typeof global.matchMedia === 'function') {
      return global.matchMedia('(prefers-color-scheme: light)').matches
        ? 'light'
        : 'dark';
    }
    return 'dark';
  }

  /**
   * 应用主题偏好
   * @param value 主题偏好
   * @returns 生效主题
   */
  function applyTheme(value) {
    preference = isValidTheme(value) ? value : 'system';
    var resolved = resolveTheme(preference);
    document.documentElement.setAttribute('data-theme', resolved);
    document.documentElement.setAttribute('data-theme-preference', preference);
    if (selectNode && selectNode.value !== preference) {
      selectNode.value = preference;
    }
    return resolved;
  }

  /**
   * 监听系统主题变化
   */
  function watchSystemTheme() {
    if (typeof global.matchMedia !== 'function') {
      return;
    }
    mediaQuery = global.matchMedia('(prefers-color-scheme: light)');
    var onChange = function () {
      if (preference === 'system') {
        applyTheme('system');
      }
    };
    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', onChange);
    } else if (typeof mediaQuery.addListener === 'function') {
      mediaQuery.addListener(onChange);
    }
  }

  /**
   * 初始化主题控制
   * @param node 主题下拉框
   * @returns 生效主题
   */
  function initTheme(node) {
    selectNode = node || document.getElementById('theme-select');
    var stored = readStoredTheme();
    applyTheme(stored);
    if (selectNode) {
      selectNode.addEventListener('change', function () {
        var next = isValidTheme(selectNode.value) ? selectNode.value : 'system';
        storeTheme(next);
        applyTheme(next);
      });
    }
    watchSystemTheme();
    return resolveTheme(preference);
  }

  /**
   * 读取当前主题偏好
   * @returns 主题偏好
   */
  function getPreference() {
    return preference;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      initTheme();
    });
  } else {
    initTheme();
  }

  global.YunaTheme = {
    init: initTheme,
    apply: applyTheme,
    resolve: resolveTheme,
    getPreference: getPreference,
  };
})(window);
