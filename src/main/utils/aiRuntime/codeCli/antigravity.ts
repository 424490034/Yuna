// info Antigravity CLI 启动准备
// info 凭据仅经 launch env 注入（GEMINI_API_KEY / GOOGLE_GEMINI_BASE_URL），不写 ~/.gemini
// info 数据目录以 --gemini_dir 隔离到平台 userData，官方登录/设置不受平台托管干扰

import * as fs from 'node:fs';
import * as path from 'node:path';

import { app } from 'electron';

import { aiLogger } from '../../logger';
import {
  ANTIGRAVITY_MODEL_PATH_SEPARATOR,
  formatGatewayModelId,
  GEMINI_GATEWAY_MODEL_SUFFIX,
} from '../../../../shared/utils/apiGateway';
import { withoutTrailingApiVersion } from './configRender';
import type { ResolvedProviderConfig } from '../../../../shared/types/codeCli';

// info Antigravity 启动配置（env 注入 + gemini_dir + model 地址）
export interface AntigravityLaunchConfig {
  env: Record<string, string>;
  geminiDir: string;
  model: string;
}

// info 隔离数据目录下 CLI 自身解析 settings 的固定子目录（CLI 约定）
const ANTIGRAVITY_SETTINGS_SUBDIR = 'antigravity-cli';

// info 剥离模型目录 id 的 provider 前缀（"p1/model-x" → "model-x"；无前缀原样返回）
function stripModelProviderPrefix(modelId: string, providerId: string): string {
  const prefix = `${providerId}/`;
  return modelId.startsWith(prefix) ? modelId.slice(prefix.length) : modelId;
}

// info 平台隔离数据根目录（userData/CodeCli/Antigravity）
function resolveAntigravityRoot(): string {
  return path.join(app.getPath('userData'), 'CodeCli', 'Antigravity');
}

/**
 * 原子写入文本文件：临时文件（0600 新建 + fsync）→ rename 替换，失败清理临时文件。
 * 避免进程中断时留下半截 settings.json（CLI 读取到损坏 JSON 会直接拒绝启动）。
 */
function atomicWriteFileSync(absPath: string, content: string): void {
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  // info 随机后缀避免同进程同毫秒冲突；残留同名 tmp 视为上一轮崩溃遗留
  const tmpPath = `${absPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
  let fd: number | undefined;
  try {
    fd = fs.openSync(tmpPath, 'wx', 0o600);
    fs.writeFileSync(fd, content, 'utf8');
    // info 先落盘再替换，保证 rename 后内容完整
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmpPath, absPath);
  } catch (error) {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // info 句柄可能已失效
      }
    }
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // info 临时文件清理失败不覆盖原始错误
    }
    throw error;
  }
}

/**
 * 确保隔离目录 settings.json 存在且 modelProvider 固定为 gemini
 * （Antigravity 在 gemini 模式下要求该键，写入前校验既有文件合法性）
 * 返回传给 CLI 的 --gemini_dir 目录
 */
function ensureGeminiModeSettings(): string {
  const geminiDir = resolveAntigravityRoot();
  const settingsPath = path.join(geminiDir, ANTIGRAVITY_SETTINGS_SUBDIR, 'settings.json');

  let settings: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('settings must be a JSON object');
    }
    settings = parsed;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw new Error('Failed to read Antigravity CLI settings', { cause: error });
    }
  }

  // info 原子替换：避免写入中断留下损坏的 settings.json 阻断 CLI 启动
  atomicWriteFileSync(
    settingsPath,
    `${JSON.stringify({ ...settings, modelProvider: 'gemini' }, null, 2)}\n`,
  );
  return geminiDir;
}

// info 解析后的模型地址格式化：网关模式转 gemini-api:// 路径格式，直连保持裸模型 id
function formatAntigravityModel(
  providerId: string,
  resolved: ResolvedProviderConfig,
  gateway: boolean,
  useGatewayProviderAddressing: boolean,
): string {
  // info 模型目录 id（provider/model）剥离前缀得裸模型名
  const baseModel = stripModelProviderPrefix(resolved.model ?? '', providerId);
  if (!gateway) return baseModel;
  // info 已配置网关按裸模型名路由，无需编码供应商地址；flash 模型仍需哨兵防改写
  if (!useGatewayProviderAddressing) {
    return /flash$/i.test(baseModel)
      ? `${baseModel}${GEMINI_GATEWAY_MODEL_SUFFIX}`
      : baseModel;
  }
  // info 单冒号地址无法回拆含 /models/ 分隔符的 providerId，抛错防止静默路由错位
  if (providerId.includes(ANTIGRAVITY_MODEL_PATH_SEPARATOR)) {
    throw new Error(
      `Provider id "${providerId}" contains "${ANTIGRAVITY_MODEL_PATH_SEPARATOR}" and cannot be addressed by antigravity-cli`,
    );
  }
  // info CLI 自定义模型协议：gemini-api://<providerId>/models/<apiModelId>（网关 geminiSpec 归一化还原）
  const address = `gemini-api://${formatGatewayModelId(providerId, baseModel).replace(':', ANTIGRAVITY_MODEL_PATH_SEPARATOR)}`;
  // info 以 flash 结尾的模型名会被 CLI 改写成默认模型，追加哨兵后缀规避；网关侧统一剥离后再路由
  return /flash$/i.test(baseModel) ? `${address}${GEMINI_GATEWAY_MODEL_SUFFIX}` : address;
}

/**
 * 构建 Antigravity 启动配置：
 * - 网关模式：baseUrl/key 指向本地网关，模型转 gemini-api:// 地址
 * - 直连模式：baseUrl 由供应商地址剥离版本段（@google/genai 自行追加 /v1beta）
 * - 均要求 apiKey 可用，model id 经壳安全校验后写入隔离 settings 并随 --model 注入
 * - modelOverride：面板所选模型（模型目录 id），优先于 provider 默认模型
 */
export function prepareAntigravityLaunch(input: {
  providerId: string;
  resolved: ResolvedProviderConfig;
  modelOverride?: string;
  gateway: boolean;
  isShellSafeModelId: (model: string) => boolean;
  gatewayRuntime?: { baseUrl: string; apiKey: string } | null;
  // info 是否使用 gemini-api://<providerId>/models/<model> 供应商寻址（内置网关 true，已配置网关 false）
  useGatewayProviderAddressing?: boolean;
}): AntigravityLaunchConfig {
  const { providerId, resolved, modelOverride, gateway, isShellSafeModelId } = input;
  let apiKey: string | null;
  let baseUrl: string | null;

  if (gateway) {
    const gatewayRuntime = input.gatewayRuntime;
    if (!gatewayRuntime) throw new Error('本地 API 网关未就绪，无法以网关模式启动 Antigravity CLI');
    apiKey = gatewayRuntime.apiKey;
    baseUrl = gatewayRuntime.baseUrl;
  } else {
    apiKey = resolved.apiKey;
    baseUrl = resolved.baseUrl;
  }

  if (!apiKey) throw new Error('Antigravity CLI requires an API key');

  // info 面板所选模型优先；模型目录 id（provider/model）剥离前缀得裸模型名
  const model = formatAntigravityModel(
    providerId,
    { ...resolved, model: modelOverride ?? resolved.model },
    gateway,
    input.useGatewayProviderAddressing !== false,
  );
  // info 拒绝不安全模型 id 先于 settings 写入，避免注定失败的启动污染隔离 settings
  if (!isShellSafeModelId(model)) {
    throw new Error(`Unsupported model id for antigravity-cli: ${model}`);
  }

  return {
    env: {
      GEMINI_API_KEY: apiKey,
      // info 与配置写入一致：@google/genai 自行追加 /v1beta，启动 env 去掉末尾版本段
      ...(baseUrl ? { GOOGLE_GEMINI_BASE_URL: withoutTrailingApiVersion(baseUrl) } : {}),
    },
    geminiDir: ensureGeminiModeSettings(),
    model,
  };
}

// info 启动准备失败统一记录日志（消息已含原因，error 原样透传给调用方展示）
export function logAntigravityLaunchFailure(error: unknown): void {
  aiLogger.warn(
    `[codeCli] Antigravity CLI 启动准备失败: ${error instanceof Error ? error.message : String(error)}`,
  );
}
