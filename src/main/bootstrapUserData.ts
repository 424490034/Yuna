/**
 * @file userData 环境隔离引导（开发/生产数据分离 + 单实例锁解耦 + 便携模式）
 * info 开发实例与生产安装版默认共用同一 userData（%APPDATA%/Yuna），会引发两类问题：
 * info 1. 单实例锁的 lockfile 位于 userData，生产软件运行时开发实例抢锁失败直接退出；
 * info 2. electron-store、async/settings.json 等数据读写混用同一目录，两侧数据互相污染。
 * info 本模块必须作为 main.ts 的第一个 import：CJS 产物中模块按 import 顺序求值，
 * info 确保重定向先于所有业务模块的顶层 userData 读取，也先于 requestSingleInstanceLock()。
 * info 目录优先级：YUNA_DEBUG_USER_DATA > YUNA_PORTABLE_DIR > --portable[=path] > 打包默认目录（安装目录同级 yuna_database） > 开发默认目录。
 */
import path from 'path';
import { app } from 'electron';
import { resolveUserDataDir } from './utils/userDataPath';
import {
  prepareUserDataDir,
  resolveEffectiveUserDataDir,
  resolveUserDataTempDir,
} from './utils/userDataDirPrepare';

// info 仅计算目录字符串，不读写业务数据；必须在 app ready 前设置
const decision = resolveUserDataDir({
  env: process.env,
  argv: process.argv,
  isPackaged: app.isPackaged === true,
  cwd: process.cwd(),
  appData: app.getPath('appData'),
  execDir: path.dirname(process.execPath),
});

// info 打包形态默认使用安装目录同级的 yuna_database；创建或写探测失败则保持 Electron 默认 userData
const effectiveDir = resolveEffectiveUserDataDir(decision);
if (effectiveDir) {
  app.setPath('userData', effectiveDir);
  // info 同步导出最终 userData：主进程与 worker 的浏览器 relay 发现目录等共享路径都要跟它走
  process.env.YUNA_USER_DATA_DIR = effectiveDir;
  // info 打包默认目录下把 TEMP/TMP 也指向 userData/temp，避开系统临时目录被安全软件锁定
  if (decision.source === 'packaged-default') {
    const tempDir = resolveUserDataTempDir(effectiveDir);
    if (prepareUserDataDir(tempDir)) {
      process.env.TEMP = tempDir;
      process.env.TMP = tempDir;
    }
  }
}
