/**
 * 自定义 Jest test environment
 *
 * 在 jsdom 初始化前拦截 canvas 原生模块解析，避免因 canvas.node 二进制缺失导致测试失败。
 * canvas 是 jsdom 的可选依赖，被 pnpm overrides 移除（"canvas": "-"），
 * 但 openclaw 依赖链中的 canvas 包被安装到外部路径且原生二进制不存在。
 *
 * 在模块加载阶段（constructor 执行前）拦截 Module._resolveFilename，
 * 使 require.resolve('canvas') 抛出 MODULE_NOT_FOUND，
 * jsdom 的 try/catch 检测到后跳过 canvas 加载。
 */

const Module = require('module');
const originalResolve = Module._resolveFilename;

Module._resolveFilename = function (request, parent, isMain, options) {
  if (request === 'canvas') {
    const err = new Error("Cannot find module 'canvas'");
    err.code = 'MODULE_NOT_FOUND';
    throw err;
  }
  return originalResolve.call(this, request, parent, isMain, options);
};

const JSDOMEnvironment = require('jest-environment-jsdom').TestEnvironment;

module.exports = JSDOMEnvironment;
module.exports.default = JSDOMEnvironment;