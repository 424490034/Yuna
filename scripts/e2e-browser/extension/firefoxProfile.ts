// info Firefox 测试 profile：写入固定扩展 UUID、签名豁免与下载桥扩展 XPI
import * as fs from 'node:fs';
import * as path from 'node:path';
import JSZip from 'jszip';

// info 扩展附加组件标识
export const FIREFOX_ADDON_ID = 'download-bridge@yuna.local';

// info 固定扩展 UUID，保证 moz-extension 来源稳定
export const FIREFOX_EXTENSION_UUID =
  '2f0c1a7e-9b21-4c5d-8e3f-6a1b2c3d4e5f';

// info 以标签页加载的扩展弹窗地址
export const FIREFOX_POPUP_URL = `moz-extension://${FIREFOX_EXTENSION_UUID}/src/popup.html`;

/**
 * 递归写入目录内容到 ZIP
 * @param zip 压缩包
 * @param root 根目录
 * @param relative 相对路径
 */
async function addDirectory(
  zip: JSZip,
  root: string,
  relative = '',
): Promise<void> {
  const entries = fs.readdirSync(root, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    const absolute = path.join(root, entry.name);
    const target = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      await addDirectory(zip, absolute, target);
      continue;
    }
    zip.file(target, fs.readFileSync(absolute));
  }
}

/**
 * 写入固定扩展 UUID 与测试所需偏好
 * @param profileDir profile 目录
 */
function writeUserJs(profileDir: string): void {
  const uuids = JSON.stringify({
    [FIREFOX_ADDON_ID]: FIREFOX_EXTENSION_UUID,
  })
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
  const lines = [
    `user_pref("extensions.webextensions.uuids", "${uuids}");`,
    'user_pref("intl.locale.requested", "en-US");',
    'user_pref("browser.shell.checkDefaultBrowser", false);',
    'user_pref("browser.startup.page", 0);',
    'user_pref("browser.startup.homepage_override.mstone", "ignore");',
    'user_pref("datareporting.policy.dataSubmissionEnabled", false);',
    'user_pref("toolkit.telemetry.enabled", false);',
    'user_pref("xpinstall.signatures.required", false);',
    'user_pref("extensions.autoDisableScopes", 0);',
    'user_pref("extensions.enabledScopes", 15);',
    'user_pref("network.proxy.type", 0);',
    'user_pref("network.proxy.no_proxies_on", "localhost,127.0.0.1,::1");',
    'user_pref("network.proxy.allow_hijacking_localhost", false);',
    'user_pref("network.websocket.allowInsecureFromHTTPS", true);',
  ];
  fs.writeFileSync(
    path.join(profileDir, 'user.js'),
    `${lines.join('\n')}\n`,
  );
}

/**
 * 将扩展打包到 profile 的 extensions 目录
 * @param profileDir profile 目录
 * @param extensionDir 扩展目录
 * @returns XPI 路径
 */
async function writeExtensionXpi(
  profileDir: string,
  extensionDir: string,
): Promise<string> {
  const extensionsDir = path.join(profileDir, 'extensions');
  fs.mkdirSync(extensionsDir, { recursive: true });
  const target = path.join(extensionsDir, `${FIREFOX_ADDON_ID}.xpi`);
  // 重启场景保留已安装 XPI，避免 Firefox 子进程尚未释放文件句柄时写入失败
  if (fs.existsSync(target)) {
    return target;
  }
  const zip = new JSZip();
  await addDirectory(zip, extensionDir);
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  fs.writeFileSync(target, buffer);
  return target;
}

/**
 * 准备可直接加载扩展的 Firefox profile
 * @param input profile 与扩展目录
 * @returns XPI 路径
 */
export async function prepareFirefoxProfile(input: {
  profileDir: string;
  extensionDir: string;
}): Promise<string> {
  fs.mkdirSync(input.profileDir, { recursive: true });
  writeUserJs(input.profileDir);
  return writeExtensionXpi(input.profileDir, input.extensionDir);
}
