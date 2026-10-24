// info 内核 LSP 服务器配置桥：把 yuna settings lsp.servers 写为内核原生用户级配置文件
// info（同名覆盖内置 defaults；内核 configCache 重载时自动重读，无需独立注入协议）
// info 文件路径：<userData>/lsp/config/lsp.json（内核 getConfigDirPaths(user) 原生读取路径）

import fs from 'node:fs';
import path from 'node:path';

import { app } from 'electron';

import type { YunaLspServerConfig } from '../settings/lspSettings';

/** 取内核用户级 lsp.json 路径（<userData>/lsp/config/lsp.json） */
export function kernelLspConfigFilePath(userDataDir?: string): string {
  const base = userDataDir ?? app.getPath('userData');
  return path.join(base, 'lsp', 'config', 'lsp.json');
}

/** 把 yuna servers 映射归一为内核配置文件形状（仅保留可直传字段） */
export function toKernelConfigPayload(
  servers: Record<string, YunaLspServerConfig>,
): { servers: Record<string, unknown> } {
  const out: Record<string, unknown> = {};
  for (const [name, config] of Object.entries(servers)) {
    out[name] = {
      command: config.command,
      ...(config.args ? { args: config.args } : {}),
      ...(config.fileTypes ? { fileTypes: config.fileTypes } : {}),
      ...(config.languageId ? { languageId: config.languageId } : {}),
      ...(config.rootMarkers ? { rootMarkers: config.rootMarkers } : {}),
      ...(config.initOptions !== undefined ? { initOptions: config.initOptions } : {}),
      ...(config.settings !== undefined ? { settings: config.settings } : {}),
      ...(typeof config.disabled === 'boolean' ? { disabled: config.disabled } : {}),
      ...(typeof config.warmupTimeoutMs === 'number' ? { warmupTimeoutMs: config.warmupTimeoutMs } : {}),
      ...(typeof config.isLinter === 'boolean' ? { isLinter: config.isLinter } : {}),
    };
  }
  return { servers: out };
}

/** 原子写入内核 lsp.json（目录懒创建；写入失败抛出由调用方降级） */
export function writeKernelLspConfigFile(
  servers: Record<string, YunaLspServerConfig>,
  userDataDir?: string,
): void {
  const filePath = kernelLspConfigFilePath(userDataDir);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const payload = JSON.stringify(toKernelConfigPayload(servers), null, 2);
  // info 原子写：临时文件 + rename，防半写导致内核读到损坏 JSON
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, payload, 'utf-8');
  fs.renameSync(tmpPath, filePath);
}
