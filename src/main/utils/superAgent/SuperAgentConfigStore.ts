/**
 * Super Agent 模块配置存储。
 *
 * 只持久化最后一次选择的模块文件夹；写入使用同目录临时文件原子替换。
 */
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  createSuperAgentFault,
  type SuperAgentModuleSelection,
  type SuperAgentResult,
} from '../../../shared/superAgent/contracts';

// 配置结构版本
export const SUPER_AGENT_CONFIG_STORE_VERSION = 1;

// 配置结构
export interface SuperAgentConfigData {
  version: typeof SUPER_AGENT_CONFIG_STORE_VERSION;
  activeModule: { selection: SuperAgentModuleSelection } | null;
}

// 读取结果
export interface SuperAgentConfigLoadResult {
  config: SuperAgentConfigData;
  readable: boolean;
}

// 配置存储
export class SuperAgentConfigStore {
  readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
  }

  // 读取配置；不存在或损坏按未配置处理
  async load(): Promise<SuperAgentConfigLoadResult> {
    try {
      const raw = JSON.parse(await readFile(this.filePath, 'utf8')) as unknown;
      if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
        const record = raw as Record<string, unknown>;
        if (
          record.version === SUPER_AGENT_CONFIG_STORE_VERSION &&
          Object.hasOwn(record, 'activeModule')
        ) {
          const active = record.activeModule;
          if (active === null) {
            return { config: { version: SUPER_AGENT_CONFIG_STORE_VERSION, activeModule: null }, readable: true };
          }
          if (typeof active === 'object' && active !== null && !Array.isArray(active)) {
            const selection = (active as Record<string, unknown>).selection;
            if (
              typeof selection === 'object' &&
              selection !== null &&
              !Array.isArray(selection) &&
              (selection as Record<string, unknown>).kind === 'folder' &&
              typeof (selection as Record<string, unknown>).path === 'string'
            ) {
              return {
                config: {
                  version: SUPER_AGENT_CONFIG_STORE_VERSION,
                  activeModule: {
                    selection: {
                      kind: 'folder',
                      path: (selection as Record<string, unknown>).path as string,
                    },
                  },
                },
                readable: true,
              };
            }
          }
        }
      }
    } catch {
      // 不存在、损坏或不可读时回落到未配置
    }
    return { config: { version: SUPER_AGENT_CONFIG_STORE_VERSION, activeModule: null }, readable: false };
  }

  // 原子写入配置
  private async write(config: SuperAgentConfigData): Promise<{ ok: true; value: null } | { ok: false; fault: ReturnType<typeof createSuperAgentFault> }> {
    try {
      await mkdir(path.dirname(this.filePath), { recursive: true });
      const tempPath = `${this.filePath}.${randomUUID()}.tmp`;
      await writeFile(tempPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
      await rename(tempPath, this.filePath);
      return { ok: true, value: null };
    } catch {
      return { ok: false, fault: createSuperAgentFault({ code: 'internal_error', detail: { stage: 'config_write' } }) };
    }
  }

  // 保存最后有效模块选择
  async saveActiveModule(selection: SuperAgentModuleSelection): Promise<SuperAgentResult<null>> {
    return this.write({ version: SUPER_AGENT_CONFIG_STORE_VERSION, activeModule: { selection } });
  }

  // 清空模块选择
  async clearActiveModule(): Promise<SuperAgentResult<null>> {
    return this.write({ version: SUPER_AGENT_CONFIG_STORE_VERSION, activeModule: null });
  }
}
