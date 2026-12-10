// info 构建期合成 Chromium 合并扩展：以 v2 侧边栏为底座，并入下载接管运行时
// info 产物只用于 Chromium（Chrome/Edge）；Firefox 继续使用 resources/download-extension 弹出式扩展
// info 源码不重复：v2 与下载各自保留单一来源，本脚本在构建期拼装出合并目录

import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');

// info v2 侧边栏扩展源（底座）
const v2SourceDir = path.join(appRoot, 'resources', 'browser-relay', 'extension');

// info 下载接管扩展源（并入）
const downloadSourceDir = path.join(appRoot, 'resources', 'download-extension');

// info 合成产物目录，默认 build 下，可通过首个参数覆盖
const outDir = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(appRoot, 'build', 'browser-relay-extension-merged');

// info 从下载扩展并入的子目录（保留相对路径，保证 getURL/importScripts 不失效）
const DOWNLOAD_MERGE_DIRS = ['shared', 'src', 'vendor'];

// info 下载运行时脚本（合并入口顶层一次性 importScripts，避免嵌套 importScripts）
const DOWNLOAD_RUNTIME_SCRIPTS = [
  'shared/constants.js',
  'shared/url-policy.js',
  'shared/media-policy.js',
  'shared/takeover.js',
  'shared/download-ledger.js',
  'shared/takeover-probe.js',
  'shared/takeover-config.js',
  'shared/bridge-api.js',
  'shared/native-client.js',
  'vendor/secure-bridge.js',
  'shared/mbp1-envelope.js',
  'src/submit-service.js',
  'src/socket-handshake.js',
  'src/socket-client.js',
  'src/remote-client.js',
  'src/interception/hold.js',
  'src/interception/handoff.js',
  'src/interception/confirmation.js',
  'src/interception/chromium.js',
  'src/interception/firefox.js',
  'src/interception/early.js',
  'src/download-handler.js',
  'src/media-detector.js',
  'src/pairing-messages.js',
];

// info 合并后台入口：顶层先加载下载运行时，再执行 v2 后台，最后加载下载逻辑
function buildMergedBackground(v2Background) {
  const importList = DOWNLOAD_RUNTIME_SCRIPTS.map((file) => `'${file}'`).join(', ');
  return `importScripts(${importList});

${v2Background}

// info 合并入口：向下载侧 popup 暴露 relay 状态/设置，再加载下载后台
globalThis.YunaRelay.status = function () {
  return Promise.resolve({
    available: true,
    port: globalThis.YunaRelay.protocol.LEGACY_RELAY_PORT,
    hasToken: false,
    connected: relayStatus.connected,
  });
};
globalThis.YunaRelay.saveSettings = function () {
  return Promise.resolve();
};
importScripts('src/background.js');
`;
}

// info 移除下载后台内嵌的 importScripts 块（改由合并入口顶层统一加载）
function stripDownloadRelayImport(source) {
  return source.replace(
    /\n\s*if \(typeof globalThis\.importScripts === 'function'\) \{[\s\S]*?\n\s*\}\n/,
    '\n',
  );
}

// info 去重合并字符串数组
function unionArrays(...lists) {
  const seen = new Set();
  const result = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const value of list) {
      if (typeof value !== 'string' || seen.has(value)) continue;
      seen.add(value);
      result.push(value);
    }
  }
  return result;
}

// info 合并 manifest：v2 能力 + 下载扩展固定 key/popup/权限并集
function buildMergedManifest(v2Manifest, downloadManifest) {
  const v2Action = v2Manifest.action && typeof v2Manifest.action === 'object' ? v2Manifest.action : {};
  const downloadAction =
    downloadManifest.action && typeof downloadManifest.action === 'object'
      ? downloadManifest.action
      : {};
  const manifest = {
    manifest_version: 3,
    name: v2Manifest.name,
    version: v2Manifest.version,
    description: v2Manifest.description,
    ...(v2Manifest.minimum_chrome_version
      ? { minimum_chrome_version: v2Manifest.minimum_chrome_version }
      : {}),
    ...(typeof downloadManifest.key === 'string' ? { key: downloadManifest.key } : {}),
    permissions: unionArrays(v2Manifest.permissions, downloadManifest.permissions),
    host_permissions: unionArrays(v2Manifest.host_permissions, downloadManifest.host_permissions),
    background: { service_worker: 'background.js' },
    side_panel: v2Manifest.side_panel,
    action: {
      default_popup: 'src/popup.html',
      ...(v2Action.default_title || downloadAction.default_title
        ? { default_title: v2Action.default_title || downloadAction.default_title }
        : {}),
      ...(v2Action.default_icon || downloadAction.default_icon
        ? { default_icon: v2Action.default_icon || downloadAction.default_icon }
        : {}),
    },
    ...(downloadManifest.options_ui ? { options_ui: downloadManifest.options_ui } : {}),
    ...(v2Manifest.icons || downloadManifest.icons
      ? { icons: v2Manifest.icons || downloadManifest.icons }
      : {}),
    ...(v2Manifest.commands ? { commands: v2Manifest.commands } : {}),
  };
  const optional = unionArrays(downloadManifest.optional_host_permissions);
  if (optional.length > 0) {
    manifest.optional_host_permissions = optional;
  }
  return manifest;
}

// info 读取 JSON 文件
function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

// info 浏览器拒绝加载下划线保留名与测试文件，合成时过滤掉
function isNonLoadableExtensionEntry(sourcePath) {
  const base = path.basename(sourcePath);
  if (base === '_locales' || base === '_metadata') {
    return false;
  }
  if (base.startsWith('_')) {
    return true;
  }
  if (base === '.DS_Store' || base === 'Thumbs.db') {
    return true;
  }
  return /\.(test|spec)\.[cm]?[jt]sx?$/i.test(base);
}

// info 复制扩展资源时跳过不可加载条目
function extensionCopyFilter(sourcePath) {
  return !isNonLoadableExtensionEntry(sourcePath);
}

// info 校验合成产物结构，缺失即失败
function verifyOutput() {
  const manifestPath = path.join(outDir, 'manifest.json');
  const manifest = readJson(manifestPath);
  if (!manifest.side_panel || !manifest.side_panel.default_path) {
    throw new Error('合成失败：manifest 缺少 side_panel');
  }
  if (!manifest.action || manifest.action.default_popup !== 'src/popup.html') {
    throw new Error('合成失败：manifest 缺少下载 popup');
  }
  if (typeof manifest.key !== 'string' || manifest.key.length === 0) {
    throw new Error('合成失败：manifest 缺少固定 key');
  }
  if (!existsSync(path.join(outDir, 'background.js'))) {
    throw new Error('合成失败：缺少合并 background.js');
  }
  const mergedBackground = readFileSync(path.join(outDir, 'background.js'), 'utf8');
  if (!mergedBackground.includes("importScripts('src/background.js')")) {
    throw new Error('合成失败：合并 background 未加载下载后台');
  }
  const downloadBackground = readFileSync(path.join(outDir, 'src', 'background.js'), 'utf8');
  if (downloadBackground.includes("src/relay/background.js")) {
    throw new Error('合成失败：下载后台仍引用旧 relay');
  }
  if (existsSync(path.join(outDir, 'src', 'relay'))) {
    throw new Error('合成失败：产物仍包含旧 relay 目录');
  }
  return manifest;
}

// info 执行合成
function compose() {
  if (!existsSync(v2SourceDir)) {
    throw new Error(`缺少 v2 扩展源: ${v2SourceDir}`);
  }
  if (!existsSync(downloadSourceDir)) {
    throw new Error(`缺少下载扩展源: ${downloadSourceDir}`);
  }
  const v2Manifest = readJson(path.join(v2SourceDir, 'manifest.json'));
  const downloadManifest = readJson(path.join(downloadSourceDir, 'manifest.chrome.json'));

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  cpSync(v2SourceDir, outDir, { recursive: true, filter: extensionCopyFilter });

  for (const dir of DOWNLOAD_MERGE_DIRS) {
    const from = path.join(downloadSourceDir, dir);
    if (!existsSync(from)) continue;
    cpSync(from, path.join(outDir, dir), { recursive: true, filter: extensionCopyFilter });
  }

  // info 旧 relay 由 v2 relay 取代，产物中彻底移除
  rmSync(path.join(outDir, 'src', 'relay'), { recursive: true, force: true });

  const downloadBackgroundPath = path.join(outDir, 'src', 'background.js');
  writeFileSync(
    downloadBackgroundPath,
    stripDownloadRelayImport(readFileSync(downloadBackgroundPath, 'utf8')),
    'utf8',
  );

  const v2Background = readFileSync(path.join(v2SourceDir, 'background.js'), 'utf8');
  writeFileSync(path.join(outDir, 'background.js'), buildMergedBackground(v2Background), 'utf8');

  writeFileSync(
    path.join(outDir, 'manifest.json'),
    `${JSON.stringify(buildMergedManifest(v2Manifest, downloadManifest), null, '\t')}\n`,
    'utf8',
  );

  const manifest = verifyOutput();
  console.log(`[compose-browser-relay] 合成完成: ${outDir}`);
  console.log(
    `[compose-browser-relay] name=${manifest.name} permissions=${manifest.permissions.length} popup=${manifest.action.default_popup} sidePanel=${manifest.side_panel.default_path}`,
  );
}

compose();
