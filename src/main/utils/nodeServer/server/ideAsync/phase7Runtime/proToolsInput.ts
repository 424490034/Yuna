/**
 * 专业工具域输入校验 — 显式启用、注册表、允许目录、策略与环境变量的安全读取。
 */

import fs from 'node:fs';
import path from 'node:path';

import {
  PRO_TOOL_ADAPTER_IDS,
  type ProToolAdapterId,
} from '../../../../aiRuntime/ide/proTools/proToolAdaptersCore';
import type { ProToolPolicy } from '../../../../aiRuntime/ide/proTools/proToolPolicyCore';
import {
  PRO_TOOL_IDS,
  type ProToolConfigMap,
  type ProToolId,
} from '../../../../aiRuntime/ide/proTools/proToolRegistryCore';
import { Phase7RuntimeDomainError } from './types';
import {
  isRecord,
  readBoundedNumber,
  readOptionalBoolean,
  readRequiredString,
  readStringArray,
} from './support';
import { readWriteAllowedRoots, readWriteCwd } from './writePathSupport';

/** 默认任务超时（毫秒） */
const PRO_TOOL_DEFAULT_TIMEOUT_MS = 30_000;
/** 任务超时上限（毫秒） */
const PRO_TOOL_MAX_TIMEOUT_MS = 300_000;
/** 默认输出上限（字节） */
const PRO_TOOL_DEFAULT_MAX_OUTPUT_BYTES = 1_000_000;
/** 输出上限硬上界（字节） */
const PRO_TOOL_MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/** 已校验的提交输入 */
export interface ProToolSubmitInput {
  /** 目标工具 */
  tool: ProToolAdapterId;
  /** 工作目录 */
  cwd: string;
  /** 显式注册表 */
  config: ProToolConfigMap;
  /** 调用策略 */
  policy: ProToolPolicy;
  /** 可选环境变量 */
  env?: Record<string, string>;
  /** 参数列表 */
  args: string[];
  /** 计划写入路径 */
  writePaths?: string[];
  /** 是否需要网络 */
  network: boolean;
  /** 请求超时 */
  timeoutMs: number;
  /** 输出上限 */
  maxOutputBytes: number;
}

/** 抛出负载错误 */
function invalid(message: string): never {
  throw new Phase7RuntimeDomainError('invalid-payload', message);
}

/** 抛出拒绝错误 */
function deny(message: string): never {
  throw new Phase7RuntimeDomainError('denied', message);
}

/** 判断是否为可执行任务工具 */
function isAdapterId(value: string): value is ProToolAdapterId {
  return (PRO_TOOL_ADAPTER_IDS as readonly string[]).includes(value);
}

/** 读取并校验目标工具 */
function readTool(payload: Record<string, unknown>): ProToolAdapterId {
  /** 目标工具 */
  const tool = readRequiredString(payload, 'tool');
  if (!isAdapterId(tool)) {
    invalid(`unsupported pro tool: ${tool}`);
  }
  return tool;
}

/** 读取显式注册表配置 */
function readTools(payload: Record<string, unknown>, tool: ProToolAdapterId): ProToolConfigMap {
  /** 原始注册表 */
  const raw = payload.tools;
  if (!isRecord(raw)) {
    invalid('tools registry is required');
  }
  /** 归一后的注册表 */
  const config: ProToolConfigMap = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!(PRO_TOOL_IDS as readonly string[]).includes(key)) {
      invalid(`unknown pro tool: ${key}`);
    }
    if (!isRecord(value)) {
      invalid(`tool config must be an object: ${key}`);
    }
    if (typeof value.enabled !== 'boolean') {
      invalid(`tool enabled must be a boolean: ${key}`);
    }
    if (value.executablePath !== undefined && typeof value.executablePath !== 'string') {
      invalid(`tool executablePath must be a string: ${key}`);
    }
    config[key as ProToolId] = {
      enabled: value.enabled,
      ...(typeof value.executablePath === 'string'
        ? { executablePath: value.executablePath }
        : {}),
    };
  }
  /** 目标工具配置 */
  const target = config[tool];
  if (!target?.enabled) {
    deny(`pro tool is not explicitly enabled: ${tool}`);
  }
  if (!target.executablePath || !path.isAbsolute(target.executablePath)) {
    deny(`pro tool executable must be an absolute path: ${tool}`);
  }
  if (!fs.existsSync(target.executablePath)) {
    deny(`pro tool executable does not exist: ${tool}`);
  }
  return config;
}

/** 读取检查策略 */
function readPolicy(
  payload: Record<string, unknown>,
  tool: ProToolAdapterId,
  roots: readonly string[],
  timeoutMs: number,
  maxOutputBytes: number,
): ProToolPolicy {
  return {
    enabled: true,
    allowedTools: [tool],
    allowedRoots: roots,
    maxRuntimeMs: timeoutMs,
    maxOutputBytes,
    readOnly: readOptionalBoolean(payload, 'readOnly') === true,
    allowNetwork: readOptionalBoolean(payload, 'allowNetwork') === true,
  };
}

/** 读取可选环境变量 */
function readEnv(payload: Record<string, unknown>): Record<string, string> | undefined {
  /** 原始环境变量 */
  const raw = payload.env;
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (!isRecord(raw)) {
    invalid('env must be an object');
  }
  /** 归一后的环境变量 */
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value !== 'string') {
      invalid(`env value must be a string: ${key}`);
    }
    env[key] = value;
  }
  return env;
}

/** 读取并校验完整提交输入 */
export function readProToolSubmitInput(
  payload: Record<string, unknown>,
): ProToolSubmitInput {
  /** 显式启用标记 */
  const enabled = readOptionalBoolean(payload, 'enabled');
  if (enabled !== true) {
    deny('explicit enable is required');
  }
  /** 目标工具 */
  const tool = readTool(payload);
  /** 允许根 */
  const roots = readWriteAllowedRoots(payload);
  /** 工作目录 */
  const cwd = readWriteCwd(payload, roots);
  /** 显式注册表 */
  const config = readTools(payload, tool);
  /** 请求超时 */
  const timeoutMs = readBoundedNumber(payload, 'timeoutMs', 1, PRO_TOOL_MAX_TIMEOUT_MS)
    ?? PRO_TOOL_DEFAULT_TIMEOUT_MS;
  /** 输出上限 */
  const maxOutputBytes =
    readBoundedNumber(payload, 'maxOutputBytes', 1, PRO_TOOL_MAX_OUTPUT_BYTES)
    ?? PRO_TOOL_DEFAULT_MAX_OUTPUT_BYTES;
  /** 调用策略 */
  const policy = readPolicy(payload, tool, roots, timeoutMs, maxOutputBytes);
  /** 附加环境变量 */
  const env = readEnv(payload);
  /** 参数列表 */
  const args = readStringArray(payload, 'args') ?? [];
  /** 计划写入路径 */
  const writePaths = readStringArray(payload, 'writePaths');
  /** 是否需要网络 */
  const network = readOptionalBoolean(payload, 'network') === true;
  return {
    tool,
    cwd,
    config,
    policy,
    args,
    network,
    timeoutMs,
    maxOutputBytes,
    ...(env === undefined ? {} : { env }),
    ...(writePaths === undefined ? {} : { writePaths }),
  };
}
