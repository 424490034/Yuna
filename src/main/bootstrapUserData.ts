/**
 * @file userData 环境隔离引导（开发/生产数据分离 + 单实例锁解耦 + 便携模式）
 * info 开发实例与生产安装版默认共用同一 userData（%APPDATA%/Yuna），会引发两类问题：
 * info 1. 单实例锁的 lockfile 位于 userData，生产软件运行时开发实例抢锁失败直接退出；
 * info 2. electron-store、async/settings.json 等数据读写混用同一目录，两侧数据互相污染。
 * info 本模块必须作为 main.ts 的第一个 import：CJS 产物中模块按 import 顺序求值，
 * info 确保重定向先于所有业务模块的顶层 userData 读取，也先于 requestSingleInstanceLock()。
 * info 目录优先级：YUNA_DEBUG_USER_DATA > YUNA_PORTABLE_DIR > --portable[=path] > 安装器数据目录选择 > 打包默认目录（安装目录同级 yuna_database） > 开发默认目录。
 */
import path from 'path';
import { app } from 'electron';
import { resolveUserDataDir } from './utils/userDataPath';
import { readInstallerDataChoice } from './utils/installerDataChoice';
import {
  prepareUserDataDir,
  resolveEffectiveUserDataDir,
  resolveUserDataTempDir,
} from './utils/userDataDirPrepare';

// info 仅计算目录字符串，不读写业务数据；必须在 app ready 前设置
const execDir = path.dirname(process.execPath);
const decision = resolveUserDataDir({
  env: process.env,
  argv: process.argv,
  isPackaged: app.isPackaged === true,
  cwd: process.cwd(),
  appData: app.getPath('appData'),
  execDir,
});

// info 安装器选择仅在「打包默认」这一档生效；调试/便携覆盖仍最高优先
const installerChoice =
  decision.source === 'packaged-default' ? readInstallerDataChoice(execDir) : null;

// info 最终 userData 目录；null 表示保持 Electron 默认（%APPDATA%\Yuna）
let effectiveDir: string | null = null;
// info 是否把 TEMP/TMP 重定向到 <userData>\temp（仅新数据目录/自定义目录启用）
let redirectTemp = false;

if (installerChoice?.mode === 'system') {
  // info 安装器选择「系统默认」：保持 Electron 默认 userData 与系统 TEMP，不 setPath
} else if (installerChoice?.mode === 'custom') {
  // info 自定义数据根目录不可写时静默回退 Electron 默认（不阻塞启动）
  if (prepareUserDataDir(installerChoice.root)) {
    effectiveDir = installerChoice.root;
    redirectTemp = true;
  } else {
    console.warn(`[userData] 自定义数据目录不可用，回退系统默认：${installerChoice.root}`);
  }
} else {
  // info 未配置安装器选择 / 选择 yuna_database：沿用原逻辑（打包默认目录创建失败则回退 Electron 默认）
  effectiveDir = resolveEffectiveUserDataDir(decision);
  redirectTemp = decision.source === 'packaged-default' && effectiveDir !== null;
}

if (effectiveDir) {
  app.setPath('userData', effectiveDir);
  // info 同步导出最终 userData：主进程与 worker 的浏览器 relay 发现目录等共享路径都要跟它走
  process.env.YUNA_USER_DATA_DIR = effectiveDir;
  // info 新数据目录下把 TEMP/TMP 也指向 userData/temp，避开系统临时目录被安全软件锁定
  if (redirectTemp) {
    const tempDir = resolveUserDataTempDir(effectiveDir);
    if (prepareUserDataDir(tempDir)) {
      process.env.TEMP = tempDir;
      process.env.TMP = tempDir;
    }
  }
} else {
  // info 回退 Electron 默认 userData 时同样导出，保证主进程/worker 的共享发现目录一致
  process.env.YUNA_USER_DATA_DIR = app.getPath('userData');
}
