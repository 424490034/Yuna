/**
 * OpenClaw 启动编排
 * 负责预装技能部署和 Gateway 自动启动的顺序控制
 * 技能部署采用非阻塞方式，不延迟 Gateway 启动
 */
import type { BrowserWindow } from 'electron';
import { logger } from './logger';
import { getGatewayManager } from '../../nodeServer/server/openclaw/instance';
import { ensurePreinstalledSkillsInstalled, trimBundledOpenClawSkillsAndConfigs } from './skill-config';
import { OpenClawControlModel } from '../../nodeServer/store/ai/openclawControl';
import { syncAllProviderAuthToRuntime } from '../services/providers/provider-runtime-sync';
import { ensureOpenClawProviderTimeoutDefaults } from './openclaw-auth';
import {
  autoInstallCliIfNeeded,
  generateCompletionCache,
  installCompletionToProfile,
} from './openclaw-cli';
import { ensureAllBundledPluginsInstalled } from './plugin-install';

/**
 * 预装技能部署 + Gateway 自动启动
 * 技能部署采用非阻塞方式（fire-and-forget），不延迟 Gateway 启动
 * Gateway 启动后会在运行时发现已部署的技能
 */
export async function deploySkillsAndStartGateway(
  mainWindow: BrowserWindow | null,
): Promise<void> {
  // info 初始化 OpenClaw logger，确保 Gateway 诊断日志落盘（未初始化时日志会静默丢弃）
  logger.init();

  // info 历史安装迁移：补齐 provider 600s 空闲超时（幂等）
  try {
    const updatedProviders = await ensureOpenClawProviderTimeoutDefaults();
    if (updatedProviders.length > 0) {
      logger.info(
        `[openclaw-startup] Provider timeout defaults updated: ${updatedProviders.join(', ')}`,
      );
    }
  } catch (error) {
    logger.warn(
      '[openclaw-startup] Provider timeout defaults migration failed:',
      error,
    );
  }

  // info 预装技能部署（非阻塞，不延迟 Gateway 启动）
  void ensurePreinstalledSkillsInstalled()
    .then(() => {
      logger.info(
        '[openclaw-startup] Preinstalled skills deployment completed',
      );
    })
    .catch((err) => {
      logger.error(
        '[openclaw-startup] Preinstalled skills deployment error:',
        err,
      );
    });

  // info 运行时修剪 OpenClaw 内置技能（非阻塞）
  // 物理删除非白名单技能 + 清理 openclaw.json 中的残留配置
  void trimBundledOpenClawSkillsAndConfigs()
    .then(({ removed, removedConfigs, kept }) => {
      if (removed > 0 || removedConfigs > 0) {
        logger.info(
          `[openclaw-startup] Trimmed bundled OpenClaw skills: removed ${removed}, pruned configs ${removedConfigs}, kept ${kept.join(', ')}`,
        );
      }
    })
    .catch((err) => {
      logger.warn('[openclaw-startup] Trim bundled skills warning:', err);
    });

  // info 插件部署（必须阻塞，在 Gateway 启动前完成，否则 Gateway 找不到插件）
  try {
    await ensureAllBundledPluginsInstalled();
    logger.info('[openclaw-startup] Bundled plugins installation completed');
  } catch (err) {
    logger.warn(
      '[openclaw-startup] Bundled plugins installation warning:',
      err,
    );
  }

  // info Gateway 自动启动
  try {
    const gatewayAutoStart =
      await OpenClawControlModel.getSetting('gatewayAutoStart');
    console.log('gatewayAutoStart', gatewayAutoStart);
    if (gatewayAutoStart) {
      await syncAllProviderAuthToRuntime();
      logger.info('[openclaw-startup] Auto-starting Gateway...');
      const gatewayManager = getGatewayManager();
      await gatewayManager.start();
      logger.info('[openclaw-startup] Gateway auto-start succeeded');

      // info OpenClaw CLI 自动安装（仅在 Gateway 启动成功后触发，避免不使用 OpenClaw 的用户冗余安装）
      await autoInstallOpenClawCli();
    } else {
      logger.info('[openclaw-startup] Gateway auto-start disabled in settings');
    }
  } catch (error) {
    logger.error('[openclaw-startup] Gateway auto-start failed:', error);
    mainWindow?.webContents.send('gateway:error', String(error));
  }
}

/**
 * OpenClaw CLI 自动安装（由 Gateway 启动成功后触发，不使用 OpenClaw 的用户不会执行）
 */
export async function autoInstallOpenClawCli(): Promise<void> {
  try {
    const result = await autoInstallCliIfNeeded();
    logger.info(
      `[openclaw-startup] CLI auto-install completed: shim=${result.shimCreated}, path=${result.pathUpdated}`,
    );
    if (result.error) {
      logger.warn(
        `[openclaw-startup] CLI auto-install warning: ${result.error}`,
      );
    }
    generateCompletionCache();
    installCompletionToProfile();
  } catch (err) {
    logger.error('[openclaw-startup] CLI auto-install error:', err);
  }
}
