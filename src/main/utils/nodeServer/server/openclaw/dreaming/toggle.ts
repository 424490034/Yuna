import type { LogicFuncProps } from '../../../router';
import { mutateOpenClawConfig } from '../../../../openclaw/gateway/config-delivery';
import { logger } from '../../../../openclaw/utils/logger';

/** 切换梦境系统响应类型 */
interface DreamingToggleResponse {
  success: boolean;
  data?: {
    enabled: boolean;
  };
  error?: string;
}

/** 梦境配置结构 */
interface DreamingConfig {
  enabled?: boolean;
  [key: string]: unknown;
}

/** 插件条目配置 */
interface PluginEntryConfig {
  enabled?: boolean;
  config?: {
    dreaming?: DreamingConfig;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

/** 切换梦境系统开关 */
export default async function ({
  requestBody,
}: LogicFuncProps<
  { enabled: boolean },
  unknown
>): Promise<DreamingToggleResponse> {
  try {
    /** 参数验证 */
    const body = requestBody.body;

    /** 检查参数是否存在 */
    if (!body) {
      return { success: false, error: '缺少请求参数' };
    }

    /** 检查参数类型 */
    if (typeof body.enabled !== 'boolean') {
      return {
        success: false,
        error: '参数 enabled 必须是布尔类型',
      };
    }

    const { enabled } = body;

    /** 通过 config-delivery 写入配置 */
    await mutateOpenClawConfig((snapshot) => {
      const config = snapshot as Record<string, unknown>;

      /** 确保 plugins.entries 存在 */
      const plugins = (config.plugins && typeof config.plugins === 'object'
        ? { ...config.plugins }
        : {}) as Record<string, unknown>;
      const entries = (plugins.entries && typeof plugins.entries === 'object'
        ? { ...plugins.entries }
        : {}) as Record<string, unknown>;

      /** 获取或创建 memory-core 配置 */
      const memoryCoreEntry = entries['memory-core'] as
        | PluginEntryConfig
        | undefined;

      if (!memoryCoreEntry) {
        entries['memory-core'] = {
          enabled: true,
          config: { dreaming: { enabled } },
        };
      } else {
        if (!memoryCoreEntry.config) {
          memoryCoreEntry.config = { dreaming: { enabled } };
        } else if (!memoryCoreEntry.config.dreaming) {
          memoryCoreEntry.config.dreaming = { enabled };
        } else {
          memoryCoreEntry.config.dreaming.enabled = enabled;
        }
      }

      plugins.entries = entries;
      config.plugins = plugins;
    });

    return { success: true, data: { enabled } };
  } catch (error) {
    /** 记录详细错误日志 */
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error('[DreamingToggle] 切换失败:', error);
    return { success: false, error: errorMessage };
  }
}
