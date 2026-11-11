// info 生成 Yuna Browser Relay 扩展资源：从 OMP relay 扩展资产复制并替换品牌
// info 输出 resources/browser-relay-extension，安装时由主进程写入 userData 并盖章版本

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const sourceDir = path.join(
  appRoot,
  'build/ide/node_modules/@oh-my-pi/pi-coding-agent/src/tools/browser/relay/extension-assets',
);
const targetDir = path.join(appRoot, 'resources/browser-relay-extension');

if (!existsSync(sourceDir)) {
  console.error(`[browser-relay] OMP 扩展资产缺失: ${sourceDir}`);
  process.exit(1);
}

mkdirSync(targetDir, { recursive: true });

/** 读取源资产文本 */
function readAsset(name) {
  return readFileSync(path.join(sourceDir, name), 'utf8');
}

/** 写出目标资产 */
function writeAsset(name, content) {
  writeFileSync(path.join(targetDir, name), content, 'utf8');
}

const manifest = JSON.parse(readAsset('manifest.json.txt'));
manifest.name = 'Yuna Browser Relay';
manifest.description = 'Lets Yuna drive your existing browser tabs through a local CDP relay.';
manifest.author = 'Yuna';
manifest.homepage_url = 'https://github.com/424490034/yuan-platform';
manifest.action = { default_title: 'Yuna Browser Relay (click for settings)' };
writeAsset('manifest.json', `${JSON.stringify(manifest, null, '\t')}\n`);

const optionsHtml = readAsset('options.html.txt')
  .replaceAll('OMP Browser Relay', 'Yuna Browser Relay')
  .replaceAll('<code>omp-browser-relay</code>', '<code>Yuna Browser Relay</code>');
writeAsset('options.html', optionsHtml);

const optionsJs = readAsset('options.js.txt').replaceAll('OMP Browser Relay', 'Yuna Browser Relay');
writeAsset('options.js', optionsJs);

writeAsset('background.js', readAsset('background.js.txt'));
writeAsset('LICENSE', readAsset('LICENSE.txt'));

console.log(`[browser-relay] 已生成 ${targetDir}`);
