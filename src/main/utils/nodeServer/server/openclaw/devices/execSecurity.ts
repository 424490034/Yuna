import { readFile, writeFile } from 'fs/promises';
import { join } from 'path';
import { homedir } from 'os';

import type { LogicFuncProps } from '../../../router';

/** Exec security 配置值 */
export type ExecSecurityLevel = 'deny' | 'allowlist' | 'full';

/** 配置请求类型 */
interface ExecSecurityRequest {
  security: ExecSecurityLevel;
}

/** 配置响应类型 */
interface ExecSecurityResponse {
  success: boolean;
  security?: ExecSecurityLevel;
  error?: string;
}

const OPENCLAW_CONFIG_PATH = join(homedir(), '.openclaw', 'openclaw.json');

/**
 * 获取当前 tools.exec.security 配置
 */
async function getExecSecurity(): Promise<ExecSecurityLevel> {
  try {
    const raw = await readFile(OPENCLAW_CONFIG_PATH, 'utf-8');
    const config = JSON.parse(raw);
    return config?.tools?.exec?.security || 'allowlist';
  } catch {
    return 'allowlist';
  }
}

/**
 * 设置 tools.exec.security 配置
 */
async function setExecSecurity(security: ExecSecurityLevel): Promise<void> {
  const raw = await readFile(OPENCLAW_CONFIG_PATH, 'utf-8');
  const config = JSON.parse(raw);

  if (!config.tools) {
    config.tools = {};
  }
  if (!config.tools.exec) {
    config.tools.exec = {};
  }

  config.tools.exec.security = security;

  await writeFile(
    OPENCLAW_CONFIG_PATH,
    JSON.stringify(config, null, 2),
    'utf-8',
  );
}

/**
 * 获取/设置 tools.exec.security 配置
 * GET: 返回当前配置
 * POST: 更新配置并重启 gateway
 */
export default async function ({
  requestBody,
}: LogicFuncProps<
  ExecSecurityRequest,
  unknown
>): Promise<ExecSecurityResponse> {
  try {
    const method = requestBody.method?.toUpperCase();

    if (method === 'GET') {
      const security = await getExecSecurity();
      return { success: true, security };
    }

    if (method === 'POST') {
      const { security } = requestBody.body || {};

      if (!security || !['deny', 'allowlist', 'full'].includes(security)) {
        return {
          success: false,
          error: '无效的安全级别，可选值: deny, allowlist, full',
        };
      }

      await setExecSecurity(security as ExecSecurityLevel);

      return { success: true, security: security as ExecSecurityLevel };
    }

    return { success: false, error: '不支持的请求方法' };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
