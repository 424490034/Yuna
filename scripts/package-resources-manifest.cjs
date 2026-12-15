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
    requiredFiles: ['agent/system-base.md', 'tool/browser.md'],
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
  {
    // info CUA Windows 平台产物：共享纹理插件、Windows provider helper、动画 helper、应用捕获 helper 与 MCP 启动入口。
    id: 'cua.win-artifacts',
    category: 'cua',
    platforms: ['win'],
    from: 'resources/binaries/win32-${arch}',
    to: 'binaries',
    sourceKind: 'build',
    requiredFiles: [
      'shared-texture-hop.node',
      'shared-texture-hop.json',
      'shared-texture-ingress.node',
      'shared-texture-ingress.json',
      'frame-forwarding.node',
      'frame-forwarding.json',
      'frame-forwarding.LICENSE',
      'cua-windows/dsh-cua-windows.exe',
      'cua-windows/cua-helper.json',
      'cua-windows/CuaProtocol.dll',
      'cua-animations/dsh-cua-animator.exe',
      'cua-animations/dsh-cua-animator.json',
      'cua-app-cast/dsh-app-cast-helper.exe',
      'cua-app-cast/dsh-app-cast-helper.json',
      'cua-app-cast/dsh-app-cast-helper.LICENSE',
      'dsh-cua-mcp.mjs',
    ],
    executableFiles: [
      'cua-windows/dsh-cua-windows.exe',
      'cua-animations/dsh-cua-animator.exe',
      'cua-app-cast/dsh-app-cast-helper.exe',
    ],
    checksumProofs: [
      {
        record: 'shared-texture-hop.json',
        file: 'shared-texture-hop.node',
        hashField: 'sha256',
        requiredRecordFields: ['platform', 'sha256'],
      },
      {
        record: 'shared-texture-ingress.json',
        file: 'shared-texture-ingress.node',
        hashField: 'sha256',
        requiredRecordFields: ['platform', 'sha256'],
      },
      {
        record: 'frame-forwarding.json',
        file: 'frame-forwarding.node',
        hashField: 'sha256',
        requiredRecordFields: ['platform', 'sha256'],
      },
      {
        record: 'cua-windows/cua-helper.json',
        file: 'cua-windows/dsh-cua-windows.exe',
        hashField: 'sha256',
        requiredRecordFields: ['version', 'platform', 'sha256'],
      },
      {
        record: 'cua-animations/dsh-cua-animator.json',
        file: 'cua-animations/dsh-cua-animator.exe',
        hashField: 'sha256',
        requiredRecordFields: ['platform', 'sha256'],
      },
      {
        record: 'cua-app-cast/dsh-app-cast-helper.json',
        file: 'cua-app-cast/dsh-app-cast-helper.exe',
        hashField: 'sha256',
        requiredRecordFields: ['platform', 'sha256'],
      },
    ],
  },
  {
    // info CUA macOS 平台产物：共享纹理插件、macOS provider 应用包、动画 helper、应用捕获 helper 与 MCP 启动入口。
    id: 'cua.mac-artifacts',
    category: 'cua',
    platforms: ['mac'],
    from: 'resources/binaries/darwin-${arch}',
    to: 'binaries',
    sourceKind: 'build',
    requiredFiles: [
      'shared-texture-hop.node',
      'shared-texture-hop.json',
      'shared-texture-ingress.node',
      'shared-texture-ingress.json',
      'frame-forwarding.node',
      'frame-forwarding.json',
      'frame-forwarding.LICENSE',
      'cua-macos/current.json',
      'cua-animations/dsh-cua-animator',
      'cua-animations/dsh-cua-animator.json',
      'cua-app-cast/dsh-app-cast-helper',
      'cua-app-cast/dsh-app-cast-helper.json',
      'cua-app-cast/dsh-app-cast-helper.LICENSE',
      'dsh-cua-mcp.mjs',
    ],
    executableFiles: [
      'cua-animations/dsh-cua-animator',
      'cua-app-cast/dsh-app-cast-helper',
    ],
    bundleReceipt: {
      record: 'cua-macos/current.json',
      field: 'bundle',
      pattern: '^[a-f0-9]{64}$',
      files: [
        'cua-macos/${bundle}/DSH Computer Use.app/Contents/MacOS/dsh-cua-native',
        'cua-macos/${bundle}/DSH Computer Use.app/Contents/Info.plist',
      ],
      executableFiles: [
        'cua-macos/${bundle}/DSH Computer Use.app/Contents/MacOS/dsh-cua-native',
      ],
    },
    checksumProofs: [
      {
        record: 'shared-texture-hop.json',
        file: 'shared-texture-hop.node',
        hashField: 'sha256',
        requiredRecordFields: ['platform', 'sha256'],
      },
      {
        record: 'shared-texture-ingress.json',
        file: 'shared-texture-ingress.node',
        hashField: 'sha256',
        requiredRecordFields: ['platform', 'sha256'],
      },
      {
        record: 'frame-forwarding.json',
        file: 'frame-forwarding.node',
        hashField: 'sha256',
        requiredRecordFields: ['platform', 'sha256'],
      },
      {
        record: 'cua-animations/dsh-cua-animator.json',
        file: 'cua-animations/dsh-cua-animator',
        hashField: 'sha256',
        requiredRecordFields: ['platform', 'sha256'],
      },
      {
        record: 'cua-app-cast/dsh-app-cast-helper.json',
        file: 'cua-app-cast/dsh-app-cast-helper',
        hashField: 'sha256',
        requiredRecordFields: ['platform', 'sha256'],
      },
    ],
  },
];

module.exports = { REQUIRED_RESOURCE_LAYOUT };
