// info electron-is 的 Jest mock
// info 模拟 electron-is 的接口，避免在测试中加载原生 Electron 模块
module.exports = {
  production: () => false,
  dev: () => true,
  development: () => true,
  mac: () => false,
  win: () => true,
  linux: () => false,
  main: () => true,
  renderer: () => false,
};