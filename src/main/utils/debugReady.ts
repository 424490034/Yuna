/**
 * @file 调试就绪标记文件管理（配合 pnpm start:debug 使用）
 * info 外部 agent 通过轮询 ready.json 获知应用启动完成状态与各调试端口实际值
 */
import fs from 'fs';
import path from 'path';

// info 调试就绪标记文件目录（仅调试模式写入，与调试 userData 缓存同级）
// info 路径约定同时存在于 vite.config.ts（启动清理/退出兜底）与本文档（SOP），
// info 修改路径需同步三处
const DEBUG_READY_DIR = path.resolve(process.cwd(), 'node_modules/.cache/yuna-debug');

// info 默认主进程 Inspector 端口（与 start:debug 脚本保持一致）
const DEFAULT_INSPECT_PORT = 9229;

// info 是否处于调试模式（由 start:debug 脚本注入的环境变量判定）
export const isDebugMode = (): boolean => Boolean(process.env.YUNA_DEBUG_CDP_PORT);

// info 是否为 IDE 专属调试会话（YUNA_DEBUG_STARTUP=ide，配合 pnpm start:debug:ide 使用）：
// info 跳过主窗口、仅启动 IDE 窗口，与主窗口调试会话（start:debug）可并行运行
export const isIdeOnlyDebugMode = (): boolean =>
  isDebugMode() && process.env.YUNA_DEBUG_STARTUP === 'ide';

// info 就绪标记文件名按会话模式区分：主窗口会话写 ready.json，IDE 专属会话写 ready-ide.json，
// info 两类会话并行运行时互不覆盖；路径约定同时存在于 vite.config.ts（启动清理/退出兜底）与 SOP 文档，
// info 修改需同步三处
const DEBUG_READY_FILE_NAME = isIdeOnlyDebugMode() ? 'ready-ide.json' : 'ready.json';

// info 就绪标记文件完整路径
const DEBUG_READY_FILE = path.join(DEBUG_READY_DIR, DEBUG_READY_FILE_NAME);

// info 清理就绪标记文件（启动早期清除上次会话残留，退出时同步删除）
export const clearDebugReadyFile = (): void => {
  try {
    fs.rmSync(DEBUG_READY_FILE, { force: true });
  } catch {
    // 清理失败不影响应用启动与退出流程
  }
};

// info 写入就绪标记文件（nodeServer 监听成功后调用，记录实际端口供外部 agent 发现）
export const writeDebugReadyFile = (servePort: number): void => {
  if (!isDebugMode()) return;

  try {
    fs.mkdirSync(DEBUG_READY_DIR, { recursive: true });

    const payload = {
      pid: process.pid,
      mode: isIdeOnlyDebugMode() ? 'ide' : 'main',
      cdpPort: Number(process.env.YUNA_DEBUG_CDP_PORT),
      inspectPort: Number(process.env.YUNA_DEBUG_INSPECT_PORT || DEFAULT_INSPECT_PORT),
      servePort,
      startedAt: new Date().toISOString(),
    };

    fs.writeFileSync(DEBUG_READY_FILE, `${JSON.stringify(payload, null, 2)}\n`);
  } catch (err) {
    // 写入失败仅打印错误，不影响应用启动
    console.error('[debugReady] 写入就绪标记文件失败:', err);
  }
};
