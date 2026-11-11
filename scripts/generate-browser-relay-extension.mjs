// info 生成 yuna浏览器控件扩展资源：从 OMP relay 扩展资产复制并替换品牌与图标
// info 输出 resources/browser-relay-extension，安装时由主进程写入 userData 并盖章版本

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const sourceDir = path.join(
  appRoot,
  'build/ide/node_modules/@oh-my-pi/pi-coding-agent/src/tools/browser/relay/extension-assets',
);
const targetDir = path.join(appRoot, 'resources/browser-relay-extension');
const iconSourceDir = path.join(appRoot, 'assets', 'icons');
const iconTargetDir = path.join(targetDir, 'icons');

/** 扩展显示名称 */
const EXTENSION_NAME = 'yuna浏览器控件';

/** Chrome 扩展图标尺寸 */
const ICON_SIZES = ['16', '32', '48', '128'];

if (!existsSync(sourceDir)) {
  console.error(`[browser-relay] OMP 扩展资产缺失: ${sourceDir}`);
  process.exit(1);
}

mkdirSync(targetDir, { recursive: true });
mkdirSync(iconTargetDir, { recursive: true });

/** 读取源资产文本 */
function readAsset(name) {
  return readFileSync(path.join(sourceDir, name), 'utf8');
}

/** 写出目标资产 */
function writeAsset(name, content) {
  writeFileSync(path.join(targetDir, name), content, 'utf8');
}

/** 生成图标映射与文件副本 */
const icons = {};
for (const size of ICON_SIZES) {
  const source = path.join(iconSourceDir, `${size}x${size}.png`);
  if (!existsSync(source)) {
    console.error(`[browser-relay] 应用图标缺失: ${source}`);
    process.exit(1);
  }
  const relative = `icons/${size}.png`;
  copyFileSync(source, path.join(targetDir, relative));
  icons[size] = relative;
}

const manifest = JSON.parse(readAsset('manifest.json.txt'));
manifest.name = EXTENSION_NAME;
manifest.description = '让 Yuna 驱动你常用浏览器已打开的标签页与登录态。';
manifest.author = 'Yuna';
manifest.homepage_url = 'https://github.com/424490034/yuan-platform';
manifest.icons = icons;
manifest.action = {
  default_title: `${EXTENSION_NAME}（点击设置）`,
  default_icon: icons,
};
writeAsset('manifest.json', `${JSON.stringify(manifest, null, '\t')}\n`);

const optionsHtml = readAsset('options.html.txt')
  .replaceAll('OMP Browser Relay', EXTENSION_NAME)
  .replaceAll('<code>omp-browser-relay</code>', `<code>${EXTENSION_NAME}</code>`);
writeAsset('options.html', optionsHtml);

const optionsJs = readAsset('options.js.txt').replaceAll('OMP Browser Relay', EXTENSION_NAME);
writeAsset('options.js', optionsJs);

writeAsset('background.js', readAsset('background.js.txt'));
writeAsset('LICENSE', readAsset('LICENSE.txt'));

console.log(`[browser-relay] 已生成 ${targetDir}`);
