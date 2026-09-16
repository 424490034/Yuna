/**
 * @file userData 环境隔离引导（开发/生产数据分离 + 单实例锁解耦）
 * info 开发实例与生产安装版默认共用同一 userData（%APPDATA%/Yuna），会引发两类问题：
 * info 1. 单实例锁的 lockfile 位于 userData，生产软件运行时开发实例抢锁失败直接退出；
 * info 2. electron-store、async/settings.json 等数据读写混用同一目录，两侧数据互相污染。
 * info 本模块必须作为 main.ts 的第一个 import：CJS 产物中模块按 import 顺序求值，
 * info 确保重定向先于所有业务模块的顶层 userData 读取，也先于 requestSingleInstanceLock()。
 */
import { app } from 'electron';
import path from 'path';

// info 调试脚本显式指定的 userData 目录（start:debug / start:debug:ide 注入，优先级最高）
const debugUserData = process.env.YUNA_DEBUG_USER_DATA;

// info 规则一：显式变量优先（与 vite.config.ts banner 的既有分支保持一致，与打包状态无关）
if (debugUserData) {
  app.setPath('userData', path.resolve(process.cwd(), debugUserData));
} else if (!app.isPackaged) {
  // info 规则二：普通开发会话兜底重定向到 appData 下的独立目录（与生产目录同级、跨平台），
  // info 生产安装版（isPackaged=true）不做任何重定向，行为完全不变
  app.setPath('userData', path.join(app.getPath('appData'), 'Yuna-dev'));
}
