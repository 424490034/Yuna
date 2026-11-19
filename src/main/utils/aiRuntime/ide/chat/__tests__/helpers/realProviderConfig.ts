/**
 * 真实 provider 配置读取（仅测试使用，不在仓库保存任何凭证）。
 *
 * 支持：
 * - YUNA_S10_MODEL_CONFIG_FILE 指向 JSON（完整 runtimeConfig 或 { runtimeConfig }）；
 * - 否则从调试 userData 的 yuanx-providers.json 组合默认账户配置；
 * - 账户、模型可通过环境变量覆盖。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AIAssistantRuntimeConfig } from '../../../../core/types';

/** 真实 provider 配置 */
export interface RealProviderConfig {
  /** 可读标签（不含凭证） */
  label: string;
  /** 运行时配置 */
  runtimeConfig: AIAssistantRuntimeConfig;
}

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取字符串字段 */
function readString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** 默认 provider 文件路径（调试 userData） */
function defaultProviderFile(): string {
  const appData = process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'Yuna', 'yuanx-providers.json');
}

/** 从已保存的 provider 文件组合运行时配置 */
function fromProviderFile(filePath: string): RealProviderConfig | null {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(raw)) {
    return null;
  }
  const accounts = isRecord(raw.providerAccounts) ? raw.providerAccounts : {};
  const secrets = isRecord(raw.providerSecrets) ? raw.providerSecrets : {};
  const apiKeys = isRecord(raw.apiKeys) ? raw.apiKeys : {};
  const accountId =
    readString(process.env.YUNA_S10_ACCOUNT_ID) ||
    readString(raw.defaultProviderAccountId) ||
    readString(raw.defaultProvider) ||
    Object.keys(accounts)[0] ||
    '';
  if (!accountId || !isRecord(accounts[accountId])) {
    return null;
  }
  const account = accounts[accountId];
  const secret = isRecord(secrets[accountId]) ? secrets[accountId] : {};
  const apiKey = readString(secret.apiKey) || readString(apiKeys[accountId]);
  if (!apiKey) {
    return null;
  }
  const metadata = isRecord(account.metadata) ? account.metadata : {};
  const customModels = readString(metadata.customModels)
    .split(/\s+/)
    .map((item) => item.trim())
    .filter(Boolean);
  const fallbackModels = Array.isArray(account.fallbackModels)
    ? account.fallbackModels.filter((item): item is string => typeof item === 'string')
    : [];
  const modelId =
    readString(process.env.YUNA_S10_MODEL) ||
    readString(account.model) ||
    fallbackModels[0] ||
    customModels[0] ||
    '';
  const baseUrl = readString(account.baseUrl);
  const apiProtocol = readString(account.apiProtocol) || 'openai-completions';
  if (!modelId || !baseUrl) {
    return null;
  }
  const vendorId = readString(account.vendorId) || 'custom';
  const sessionId = `s10-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const runtimeConfig: AIAssistantRuntimeConfig = {
    providerKey: accountId,
    accountId,
    modelId,
    modelRef: `${accountId}/${modelId}`,
    baseUrl,
    apiKey,
    apiProtocol: apiProtocol as AIAssistantRuntimeConfig['apiProtocol'],
    vendorId,
    headers: { 'x-opencode-session': sessionId },
    sessionAffinityId: sessionId,
  };
  return {
    label: `${readString(account.label) || accountId} / ${modelId}`,
    runtimeConfig,
  };
}

/** 读取真实 provider 配置；缺失返回 null */
export function readRealProviderConfig(): RealProviderConfig | null {
  const configFile = readString(process.env.YUNA_S10_MODEL_CONFIG_FILE);
  if (configFile) {
    try {
      const parsed = JSON.parse(fs.readFileSync(configFile, 'utf8')) as unknown;
      const runtimeConfig = isRecord(parsed) && isRecord(parsed.runtimeConfig)
        ? parsed.runtimeConfig
        : parsed;
      if (
        isRecord(runtimeConfig) &&
        readString(runtimeConfig.providerKey) &&
        readString(runtimeConfig.modelId) &&
        readString(runtimeConfig.baseUrl) &&
        readString(runtimeConfig.apiKey)
      ) {
        return {
          label: `${readString(runtimeConfig.providerKey)} / ${readString(runtimeConfig.modelId)}`,
          runtimeConfig: runtimeConfig as unknown as AIAssistantRuntimeConfig,
        };
      }
    } catch {
      return null;
    }
    return null;
  }
  const providerFile = readString(process.env.YUNA_S10_PROVIDER_FILE) || defaultProviderFile();
  return fromProviderFile(providerFile);
}
