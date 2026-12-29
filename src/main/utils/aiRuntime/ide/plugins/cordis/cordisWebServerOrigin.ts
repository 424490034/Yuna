/**
 * cordisWebServerOrigin — cordis 插件 Web 服务器 origin 持有器（主进程）。
 *
 * dsh 插件客户端按「页面 origin + 相对路径」请求插件路由（/dsh-pet-7340、/plugins/...），
 * 而 cordis webServer 独立监听系统分配端口。本模块在 webServer 端口就绪后记录其
 * origin，供 nodeServer 反向代理把页面 origin 的插件路由转发到 webServer。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { aiLogger } from '../../../../logger';
import { getSharedPluginState } from '../sharedPluginState';

/** 官方 webServer 服务窄接口（getOrigin 为官方类型面；端口字段按版本线两态） */
interface WebServerLike {
  /** 监听端口（旧版线命名；0/缺失表示未就绪） */
  port?: number;
  /** 监听端口（官方 dsh-host-webserver 当前命名；缺失表示未就绪） */
  listenedPort?: number;
  /** 取本机可达 origin（如 http://127.0.0.1:41234；bind 前抛错） */
  getOrigin: () => string;
}

/** 挂载上下文窄接口（webServer 服务以服务键注册在 ctx） */
interface MountContextLike {
  webServer?: WebServerLike;
}

/** webServer origin 与端点发现文件路径（跨 chunk 共享单例） */
const webServerOriginState = getSharedPluginState('cordisWebServerOrigin.state', () => ({
  /** 当前 webServer origin（未就绪为 null） */
  webServerOrigin: null as string | null,
  /** 已写入的 runtime 状态文件路径（dispose 清理用；未写入为 null） */
  writtenRuntimeStatePath: null as string | null,
}));

/**
 * 读取当前 webServer origin
 *
 * @returns origin；webServer 未就绪为 null
 */
export function getCordisWebServerOrigin(): string | null {
  return webServerOriginState.webServerOrigin;
}

/**
 * 写入 webServer origin（测试与就绪回调用）
 *
 * @param value origin；传 null 清除
 */
export function setCordisWebServerOrigin(value: string | null): void {
  webServerOriginState.webServerOrigin = value;
}

/** 就绪探测次数上限（500ms 间隔 × 20 次 ≈ 10s，覆盖 OS 分配端口的启动窗口） */
const SETTLE_MAX_ATTEMPTS = 20;

/** 单次探测间隔（ms） */
const SETTLE_INTERVAL_MS = 500;

/**
 * dsh-pet 端点发现文件（官方 standalone 契约的宿主承载）
 *
 * dsh 生态插件（如 dsh-pet-ai-sisters）按 `$DSH_HOME/dsh-pet/standalone-runtime.json`
 * 发现运行中的 dsh-pet 控制端口（第一优先于 logs.txt 尾部端口——后者混入 desktop helper
 * 的 bridge callback 端口，时序巧合不可靠）。官方 standalone CLI 由 dsh-pet 自己写此文件；
 * 平台宿主承载 webServer 时按同一契约写（port 保持一致 webServer，token 留空——宿主 webServer
 * 无令牌，读取方 `String(info.token || '')` 容忍空值），让生态插件零改动命中权威端点。
 */
interface DshPetRuntimeStateFile {
  /** 官方 standalone 产物名（固定 dsh-pet-standalone） */
  name: string;
  /** 写入进程 pid（清理时 pid 匹配才删，保持一致官方「只删自己写的那份」语义） */
  pid: number;
  /** 写入时间 */
  startedAt: string;
  /** 实际监听端口（= cordis webServer 端口） */
  port: number;
  /** 能力令牌（宿主 webServer 无令牌，空串） */
  token: string;
  /** 设置页地址（官方字段，平台无独立设置页，回填 origin） */
  settingsUrl: string;
  /** 插件包根目录（官方字段；宿主形态无单一插件根，回填 userData 插件根） */
  pluginRoot: string;
}

/** 已写入的 runtime 状态文件路径（dispose 清理用；未写入为 null） */

/**
 * 按 dsh-pet 官方 standalone 契约写端点发现文件
 *
 * @param origin webServer origin（如 http://127.0.0.1:41234）
 * @returns 是否写入成功
 */
function writeDshPetRuntimeState(origin: string): boolean {
  try {
    // info DSH_HOME 解析保持一致 dsh 官方 dsh-home-paths：DSH_HOME 优先，缺省 ~/.dsh
    const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
    const dir = path.join(home, 'dsh-pet');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'standalone-runtime.json');
    const state: DshPetRuntimeStateFile = {
      name: 'dsh-pet-standalone',
      pid: process.pid,
      startedAt: new Date().toISOString(),
      port: new URL(origin).port ? Number(new URL(origin).port) : 80,
      token: '',
      settingsUrl: origin,
      pluginRoot: '',
    };
    fs.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
    webServerOriginState.writtenRuntimeStatePath = file;
    aiLogger.info(`[cordis] dsh-pet 端点发现文件已写: ${file} (port=${state.port})`);
    return true;
  } catch (error) {
    // info 写失败仅降级（生态插件回落 logs.txt 发现），但需可观测以便排查发现链失效
    aiLogger.warn(
      `[cordis] dsh-pet 端点发现文件写入失败（生态插件将回落 logs.txt 发现）: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return false;
  }
}

/**
 * 清理本进程写入的端点发现文件（runtime dispose 时调用；pid 不匹配不动别人的）
 */
export function clearDshPetRuntimeState(): void {
  const file = webServerOriginState.writtenRuntimeStatePath;
  webServerOriginState.writtenRuntimeStatePath = null;
  if (!file) {
    return;
  }
  try {
    const current = JSON.parse(fs.readFileSync(file, 'utf8')) as { pid?: number };
    if (current.pid === process.pid) {
      fs.rmSync(file, { force: true });
      aiLogger.info('[cordis] dsh-pet 端点发现文件已随 runtime 回收');
    }
  } catch {
    // info 文件不存在/被他人覆盖/读取失败：不清理（保持一致官方幂等语义）
  }
}

// info 异常退出跳过 runtime 卸载时，退出事件仍需清掉本进程写入的端点发现文件
process.once('exit', clearDshPetRuntimeState);

/**
 * 等待 webServer 端口就绪并记录 origin（异步，失败静默保持 null）
 *
 * @param ctx 挂载上下文（含 webServer 服务键）
 */
export async function settleCordisWebServerOrigin(ctx: unknown): Promise<void> {
  const mountCtx = ctx as MountContextLike | null;
  if (!mountCtx || typeof mountCtx !== 'object') {
    return;
  }
  for (let attempt = 0; attempt < SETTLE_MAX_ATTEMPTS; attempt += 1) {
    const server = mountCtx.webServer;
    // info 官方 dsh-host-webserver 用 listenedPort 命名绑定端口；旧版线兼容读 port
    const boundPort = server?.port ?? server?.listenedPort;
    if (
      server &&
      typeof boundPort === 'number' &&
      boundPort > 0 &&
      typeof server.getOrigin === 'function'
    ) {
      try {
        const origin = server.getOrigin();
        if (typeof origin === 'string' && origin.startsWith('http')) {
          webServerOriginState.webServerOrigin = origin;
          // info 端点发现文件：让 dsh 生态插件按官方 standalone 契约命中权威端口（失败仅降级）
          writeDshPetRuntimeState(origin);
          return;
        }
      } catch {
        // info getOrigin 异常视为未就绪，继续下一轮探测
      }
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, SETTLE_INTERVAL_MS);
    });
  }
}
