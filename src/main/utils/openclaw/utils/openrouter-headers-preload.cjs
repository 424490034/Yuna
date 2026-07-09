'use strict';

/* OpenRouter 请求头预加载脚本，为 OpenRouter API 请求注入 YuanX 标识头 */
(function () {
  /* 保存原始 fetch 引用 */
  var _f = globalThis.fetch;
  /* fetch 不存在则跳过 */
  if (typeof _f !== 'function') return;
  /* 已打过补丁则跳过，防止重复注入 */
  if (globalThis.__yuanxFetchPatched) return;
  globalThis.__yuanxFetchPatched = true;

  /* 替换全局 fetch，对 OpenRouter 请求注入自定义头 */
  globalThis.fetch = function yuanxFetch(input, init) {
    /* 提取请求 URL */
    var url =
      typeof input === 'string' ? input
        : input && typeof input === 'object' && typeof input.url === 'string'
          ? input.url : '';

    /* 仅对 OpenRouter 域名请求注入头信息 */
    if (url.indexOf('openrouter.ai') !== -1) {
      /* 浅拷贝 init 以避免修改原始对象 */
      init = init ? Object.assign({}, init) : {};
      /* 保存原始头信息 */
      var prev = init.headers;
      /* 扁平化头信息对象 */
      var flat = {};
      /* 处理 Headers 对象类型的头信息 */
      if (prev && typeof prev.forEach === 'function') {
        prev.forEach(function (v, k) { flat[k] = v; });
      } else if (prev && typeof prev === 'object') {
        /* 处理普通对象类型的头信息 */
        Object.assign(flat, prev);
      }
      /* 移除可能存在的旧标识头 */
      delete flat['http-referer'];
      delete flat['HTTP-Referer'];
      delete flat['x-title'];
      delete flat['X-Title'];
      delete flat['x-openrouter-title'];
      delete flat['X-OpenRouter-Title'];
      /* 注入 YuanX 标识头 */
      flat['HTTP-Referer'] = 'https://yuanx.com';
      flat['X-Openrouter-Title'] = 'YuanX';
      init.headers = flat;
    }
    return _f.call(globalThis, input, init);
  };
})();
