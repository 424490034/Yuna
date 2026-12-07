/**
 * package-resources-manifest.cjs
 *
 * 第八期发布必需的 extraResources 清单：源码目录、安装落位与关键文件。
 * sourceKind=static 表示源码树必须存在；build 表示构建产物，打包后必须存在。
 */

// 必需的打包资源布局（from 相对仓库根，to 相对安装 resources 根）
const REQUIRED_RESOURCE_LAYOUT = [
  {
    id: 'browser-relay.extension',
    category: 'browser-relay',
    from: 'resources/browser-relay/extension',
    to: 'browser-relay/extension',
    sourceKind: 'static',
    requiredFiles: [
      'manifest.json',
      'background.js',
      'panel.html',
      'panel.js',
      'panel.css',
      'panel/actions.js',
      'worker/relay.js',
    ],
  },
  {
    id: 'browser-relay.native-host',
    category: 'browser-relay',
    from: 'resources/browser-relay/native-host',
    to: 'browser-relay/native-host',
    sourceKind: 'static',
    requiredFiles: [
      'host.mjs',
      'host-core.js',
      'manifests/chrome.template.json',
      'manifests/edge.template.json',
      'manifests/firefox.template.json',
    ],
  },
  {
    id: 'disasm.workers',
    category: 'disasm',
    from: 'resources/disasm',
    to: 'disasm',
    sourceKind: 'static',
    requiredFiles: ['ida-worker.py', 'ghidra-worker.py', 'binja-worker.py'],
  },
  {
    id: 'ide.worker',
    category: 'ide',
    from: 'build/ide/dist',
    to: 'ide',
    sourceKind: 'build',
    requiredFiles: ['ide-tool-worker.js', 'ideTabWorkerEntry.js'],
  },
  {
    id: 'ide.vendor',
    category: 'ide',
    from: 'build/ide/vendor',
    to: 'ide/node_modules',
    sourceKind: 'build',
    requiredFiles: [],
  },
  {
    id: 'daemon',
    category: 'daemon',
    from: 'dist-electron/daemon',
    to: 'daemon',
    sourceKind: 'build',
    requiredFiles: ['brokerEntry.js'],
  },
  {
    id: 'builtin-prompts',
    category: 'prompts',
    from: 'resources/builtin-prompts',
    to: 'resources/builtin-prompts',
    sourceKind: 'static',
    requiredFiles: ['agent/system-base.md', 'tool/browser.md', 'tool/computer.md'],
  },
  {
    // info vendored OSA 服务端：build-osa-server.mjs 产出，生产 osaServerHost 唯一解析来源。
    // info 文件名随平台不同（win 为 osa-server.exe），先按平台各自登记。
    id: 'osa.server',
    category: 'osa',
    platforms: ['win'],
    from: 'resources/binaries/win32-x64/osa-server',
    to: 'binaries/osa-server',
    sourceKind: 'build',
    requiredFiles: ['osa-server.exe'],
  },
];

module.exports = { REQUIRED_RESOURCE_LAYOUT };
