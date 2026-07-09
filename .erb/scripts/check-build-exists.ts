import * as path from 'path';
import * as chalk from 'chalk';
import * as fs from 'fs';

// info 测试环境下跳过产物检查（单元测试不需要构建产物）
const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.JEST_WORKER_ID);

if (!isTestEnv) {
  // info 使用 process.cwd() 获取项目根路径（兼容 ESM/CJS 双环境）
  // info Jest 运行时 cwd 即为项目根目录
  const rootPath = process.cwd();

  const distMainPath = path.join(rootPath, 'release/app/dist/main');
  const distRendererPath = path.join(rootPath, 'release/app/dist/renderer');

  const mainPath = path.join(distMainPath, 'main.js');
  const rendererPath = path.join(distRendererPath, 'index.html');

  if (!fs.existsSync(mainPath)) {
    throw new Error(
      chalk.whiteBright.bgRed.bold(
        'The main process is not built yet. Build it by running "npm run build"',
      ),
    );
  }

  if (!fs.existsSync(rendererPath)) {
    throw new Error(
      chalk.whiteBright.bgRed.bold(
        'The renderer process is not built yet. Build it by running "npm run build"',
      ),
    );
  }
}
