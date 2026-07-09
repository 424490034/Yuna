import type { LogicFuncProps } from '../../../router';
import {
  readOpenClawConfig,
  writeOpenClawConfig,
} from '../../../../openclaw/utils/channel-config';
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

    /** 读取当前配置 */
    const config = await readOpenClawConfig();

    /** 确保 plugins.entries 存在 */
    if (!config.plugins) {
      config.plugins = { enabled: true, entries: {} };
    }
    if (!config.plugins.entries) {
      config.plugins.entries = {};
    }

    /** 获取或创建 memory-core 配置 */
    const memoryCoreEntry = config.plugins.entries['memory-core'] as
      | PluginEntryConfig
      | undefined;

    if (!memoryCoreEntry) {
      config.plugins.entries['memory-core'] = {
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

    /** 写入配置 */
    await writeOpenClawConfig(config);

    return { success: true, data: { enabled } };
  } catch (error) {
    /** 记录详细错误日志 */
    const errorMessage = error instanceof Error ? error.message : String(error);
    logger.error('[DreamingToggle] 切换失败:', error);
    return { success: false, error: errorMessage };
  }
}
