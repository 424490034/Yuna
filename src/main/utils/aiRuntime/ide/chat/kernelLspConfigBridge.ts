// info 内核 LSP 服务器配置桥：把 yuna settings lsp.servers 写为内核原生用户级配置文件
// info 内核用户层读取栈（omp getConfigDirs user 分支）：~/.omp/agent、~/.claude、~/.codex、~/.gemini + home 根
// info 本桥写 ~/.omp/agent/lsp.json（优先级最高的内核原生目录；同名覆盖内置 defaults）
// info fileTypes 缺省写 ['.'] 通配——空数组会被内核 normalizeStringArray 判 invalid 剔除整条配置
// info 仅主进程使用；worker bundle 不含本模块

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { YunaLspServerConfig } from '../settings/lspSettings';

/** 取内核用户级 lsp.json 路径（~/.omp/agent/lsp.json；测试可注入覆盖目录） */
export async function kernelLspConfigFilePath(userDataDir?: string): Promise<string> {
  // info 测试注入 userDataDir 时写到 <dir>/lsp.json；生产恒为 ~/.omp/agent/lsp.json
  if (userDataDir) {
    return path.join(userDataDir, 'lsp.json');
  }
  return path.join(os.homedir(), '.omp', 'agent', 'lsp.json');
}

/** 把 yuna servers 映射归一为内核配置文件形状（仅保留可直传字段；缺省字段补内核必需值） */
export function toKernelConfigPayload(
  servers: Record<string, YunaLspServerConfig>,
): { servers: Record<string, unknown> } {
  const out: Record<string, unknown> = {};
  for (const [name, config] of Object.entries(servers)) {
    out[name] = {
      command: config.command,
      ...(config.args && config.args.length > 0 ? { args: config.args } : {}),
      // info 内核 normalizeStringArray 空数组判 invalid 剔除整条配置：缺省补 ['.']（rootMarkers 相同通配语义）
      ...(config.fileTypes && config.fileTypes.length > 0
        ? { fileTypes: config.fileTypes }
        : { fileTypes: ['.'] }),
      ...(config.rootMarkers && config.rootMarkers.length > 0
        ? { rootMarkers: config.rootMarkers }
        : { rootMarkers: ['.'] }),
      ...(config.languageId ? { languageId: config.languageId } : {}),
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
export async function writeKernelLspConfigFile(
  servers: Record<string, YunaLspServerConfig>,
  userDataDir?: string,
): Promise<void> {
  const filePath = await kernelLspConfigFilePath(userDataDir);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const payload = JSON.stringify(toKernelConfigPayload(servers), null, 2);
  // info 原子写：临时文件 + rename，防半写导致内核读到损坏 JSON
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, payload, 'utf-8');
  fs.renameSync(tmpPath, filePath);
}
