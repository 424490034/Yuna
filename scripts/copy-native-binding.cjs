/**
 * 复制原生模块绑定文件到正确位置
 * 解决 bindings 模块在 Electron 环境中的路径问题
 */
const fs = require('fs');
const path = require('path');
const nodeAbi = require('node-abi');
const electronVersion = require('electron/package.json').version;

function getElectronAbi() {
  try {
    return nodeAbi.getAbi(electronVersion, 'electron');
  } catch (error) {
    console.warn('[copy-native-binding] 无法获取 Electron ABI，回退到 145');
    return '145';
  }
}

const abi = getElectronAbi();
const platform = process.platform;
const arch = process.arch;

const modules = [
  {
    name: 'better-sqlite3',
    source: 'build/Release/better_sqlite3.node',
    target: `lib/binding/node-v${abi}-${platform}-${arch}/better_sqlite3.node`,
  },
];

const projectRoot = path.resolve(__dirname, '..');

modules.forEach((module) => {
  const modulePath = path.join(projectRoot, 'node_modules', module.name);
  const sourcePath = path.join(modulePath, module.source);
  const targetPath = path.join(modulePath, module.target);

  if (fs.existsSync(sourcePath)) {
    const targetDir = path.dirname(targetPath);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    fs.copyFileSync(sourcePath, targetPath);
    console.log(`[copy-native-binding] 已复制 ${module.name}: ${module.target}`);
  } else {
    console.warn(`[copy-native-binding] 警告: ${module.name} 源文件不存在: ${sourcePath}`);
  }
});

console.log('[copy-native-binding] 原生模块绑定文件复制完成');
