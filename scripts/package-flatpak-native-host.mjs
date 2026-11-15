import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 仓库根目录 */
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 原生主机资源目录 */
const SOURCE_DIR = path.join(REPO_ROOT, 'resources', 'native-host');

/** 伴生包输出目录 */
const OUTPUT_DIR = path.join(REPO_ROOT, 'release', 'flatpak-native-host');

/** 需要直接复制的资源文件 */
const RESOURCE_FILES = ['host.mjs', 'host-core.js', 'README.md'];

/** 需要复制的清单模板文件 */
const TEMPLATE_FILES = [
  'chrome.template.json',
  'edge.template.json',
  'firefox.template.json',
];

/** 生成文本文件 */
const writeText = (target, content) => {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
};

/** 复制文件 */
const copyFile = (source, target) => {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
};

/** POSIX 主机启动器内容 */
const LAUNCHER_CONTENT = `#!/bin/sh
set -eu
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$HERE/host.mjs" "$@"
`;

/** POSIX 安装入口内容 */
const INSTALL_ENTRY_CONTENT = `#!/bin/sh
set -eu
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$HERE/install.mjs" "$@"
`;

/** POSIX 卸载入口内容 */
const UNINSTALL_ENTRY_CONTENT = `#!/bin/sh
set -eu
HERE=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$HERE/uninstall.mjs" "$@"
`;

/** 安装脚本内容 */
const INSTALL_SCRIPT_CONTENT = `import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOME = os.homedir();
const CONFIG_HOME = process.env.XDG_CONFIG_HOME || path.join(HOME, '.config');
const DEFAULT_FIREFOX_ID = 'download-bridge@yuna.local';
const HOST_NAME = 'com.yuna.download_host';
const PROTOCOL_VERSION = 1;
const BRIDGE_HOST = '127.0.0.1';
const BRIDGE_PORTS = [17832, 17833, 17834, 17835, 17836];

const ids = {
  chrome: (process.env.YUNA_CHROME_EXTENSION_ID || '').trim(),
  edge: (process.env.YUNA_EDGE_EXTENSION_ID || '').trim(),
  firefox: (process.env.YUNA_FIREFOX_EXTENSION_ID || DEFAULT_FIREFOX_ID).trim(),
};

const directories = {
  chrome: path.join(CONFIG_HOME, 'google-chrome', 'NativeMessagingHosts'),
  edge: path.join(CONFIG_HOME, 'microsoft-edge', 'NativeMessagingHosts'),
  firefox: path.join(HOME, '.mozilla', 'native-messaging-hosts'),
};

const files = {
  chrome: 'com.yuna.download_host.chrome.json',
  edge: 'com.yuna.download_host.edge.json',
  firefox: 'com.yuna.download_host.firefox.json',
};

const writeJson = (target, value) => {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, JSON.stringify(value, null, 2) + '\\n', 'utf8');
};

const origin = (id) => 'chrome-extension://' + id + '/';
const launcher = path.join(HERE, 'yuna-native-host.sh');
fs.chmodSync(launcher, 0o755);

const writeChromiumManifest = (browser) => {
  if (!ids[browser]) {
    return;
  }
  writeJson(path.join(directories[browser], files[browser]), {
    name: HOST_NAME,
    description: 'Yuna download bridge native host',
    path: launcher,
    type: 'stdio',
    allowed_origins: [origin(ids[browser])],
  });
};

const writeFirefoxManifest = () => {
  writeJson(path.join(directories.firefox, files.firefox), {
    name: HOST_NAME,
    description: 'Yuna download bridge native host',
    path: launcher,
    type: 'stdio',
    allowed_extensions: [ids.firefox],
  });
};

writeChromiumManifest('chrome');
writeChromiumManifest('edge');
writeFirefoxManifest();

const allowedOrigins = [];
if (ids.chrome) {
  allowedOrigins.push(origin(ids.chrome));
}
if (ids.edge) {
  allowedOrigins.push(origin(ids.edge));
}

writeJson(path.join(HERE, 'host-config.json'), {
  hostName: HOST_NAME,
  protocolVersion: PROTOCOL_VERSION,
  allowedOrigins,
  allowedExtensions: [ids.firefox],
  bridgePorts: BRIDGE_PORTS,
  bridgeHost: BRIDGE_HOST,
});

console.log('已安装 Flatpak 原生消息主机伴生清单');
`;

/** 卸载脚本内容 */
const UNINSTALL_SCRIPT_CONTENT = `import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HOME = os.homedir();
const CONFIG_HOME = process.env.XDG_CONFIG_HOME || path.join(HOME, '.config');

const targets = [
  path.join(CONFIG_HOME, 'google-chrome', 'NativeMessagingHosts', 'com.yuna.download_host.chrome.json'),
  path.join(CONFIG_HOME, 'microsoft-edge', 'NativeMessagingHosts', 'com.yuna.download_host.edge.json'),
  path.join(HOME, '.mozilla', 'native-messaging-hosts', 'com.yuna.download_host.firefox.json'),
];

for (const target of targets) {
  fs.rmSync(target, { force: true });
}

console.log('已移除 Flatpak 原生消息主机伴生清单');
`;

/** 主流程 */
const main = () => {
  if (!fs.existsSync(SOURCE_DIR)) {
    throw new Error('缺少原生主机资源目录: ' + SOURCE_DIR);
  }
  fs.rmSync(OUTPUT_DIR, { recursive: true, force: true });
  for (const file of RESOURCE_FILES) {
    copyFile(path.join(SOURCE_DIR, file), path.join(OUTPUT_DIR, file));
  }
  for (const file of TEMPLATE_FILES) {
    copyFile(
      path.join(SOURCE_DIR, 'manifests', file),
      path.join(OUTPUT_DIR, 'manifests', file),
    );
  }
  writeText(path.join(OUTPUT_DIR, 'yuna-native-host.sh'), LAUNCHER_CONTENT);
  fs.chmodSync(path.join(OUTPUT_DIR, 'yuna-native-host.sh'), 0o755);
  writeText(path.join(OUTPUT_DIR, 'install.mjs'), INSTALL_SCRIPT_CONTENT);
  writeText(path.join(OUTPUT_DIR, 'uninstall.mjs'), UNINSTALL_SCRIPT_CONTENT);
  writeText(path.join(OUTPUT_DIR, 'install-host.sh'), INSTALL_ENTRY_CONTENT);
  writeText(path.join(OUTPUT_DIR, 'uninstall-host.sh'), UNINSTALL_ENTRY_CONTENT);
  fs.chmodSync(path.join(OUTPUT_DIR, 'install-host.sh'), 0o755);
  fs.chmodSync(path.join(OUTPUT_DIR, 'uninstall-host.sh'), 0o755);
  console.log('Flatpak 原生主机伴生包已生成: ' + OUTPUT_DIR);
};

main();
