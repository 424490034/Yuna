// Windows app-cast helper 构建环境的兼容参数。
const WINDOWS_COROUTINE_COMPAT_FLAG = '/D_SILENCE_EXPERIMENTAL_COROUTINE_DEPRECATION_WARNINGS';

/**
 * 向 Windows app-cast helper 构建环境补充 MSVC 14.52 兼容参数。
 * @param {NodeJS.ProcessEnv} env 当前构建环境
 * @param {NodeJS.Platform} platform 目标平台
 * @returns {NodeJS.ProcessEnv} 兼容处理后的构建环境
 */
function withWindowsCoroutineCompat(env, platform = process.platform) {
  // 非 Windows 环境不处理
  if (platform !== 'win32') {
    return env;
  }
  // 已有编译参数
  const current = typeof env.CL === 'string' ? env.CL.trim() : '';
  // 参数已存在时不重复追加
  if (current.split(/\s+/u).includes(WINDOWS_COROUTINE_COMPAT_FLAG)) {
    return env;
  }
  // 保留既有参数并追加兼容宏
  return {
    ...env,
    CL: current ? `${current} ${WINDOWS_COROUTINE_COMPAT_FLAG}` : WINDOWS_COROUTINE_COMPAT_FLAG,
  };
}

module.exports = {
  WINDOWS_COROUTINE_COMPAT_FLAG,
  withWindowsCoroutineCompat,
};
