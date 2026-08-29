// info 最小复现脚本的空 preload（仅验证 preload 存在与加载，不做任何事）
const { contextBridge } = require('electron');

try {
  contextBridge.exposeInMainWorld('__repro__', { ping: () => 1 });
} catch (e) {
  // info 忽略
}
