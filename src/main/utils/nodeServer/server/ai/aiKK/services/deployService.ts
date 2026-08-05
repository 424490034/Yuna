import fs from 'node:fs/promises';
import path from 'node:path';
import type { WriteResult } from '../../../../types/ai/aikkTypes';
import { DeployStatus } from '../../../../types/ai/aikkTypes';
import type { DeployResult } from '../../../../types/ai/aikkTypes';
import { AI_KK_SKILLS_PATH } from '../../../../../../config/config';
import { listAgentsSnapshot, updateAgentConfig } from '../../../../../openclaw/utils/agent-config';
import { ConfigService } from './configService';
import { FileGenerator } from './fileGenerator';
import { PersonalitySyncService } from './personalitySyncService';
import { resolveAiKKWorkspaceDir } from './workspaceResolver';
import { buildIdentityTheme } from '../generators/identityMd';

/** 部署服务 - 单例模式 */
export class DeployService {
  private static instance: DeployService;
  private currentStatus: DeployStatus = DeployStatus.NOT_DEPLOYED;

  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): DeployService {
    if (!DeployService.instance) {
      DeployService.instance = new DeployService();
    }
    return DeployService.instance;
  }

  /** 获取工作目录路径（解析为 OpenClaw workspace，Gateway 引导文件读取目录） */
  private async getWorkspaceDir(): Promise<string> {
    const config = ConfigService.getInstance().getConfig();
    return resolveAiKKWorkspaceDir(config);
  }

  /** 获取部署标记文件路径 */
  private async getDeployMarkerPath(): Promise<string> {
    return path.join(await this.getWorkspaceDir(), '.aikk-deployed');
  }

  /** 检查文件是否存在 */
  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  /** 检查是否需要部署 */
  async needsDeployment(): Promise<boolean> {
    const workspaceDir = await this.getWorkspaceDir();

    // 检查部署标记文件是否存在
    const markerExists = await this.fileExists(
      await this.getDeployMarkerPath(),
    );
    if (markerExists) {
      return false;
    }

    // 检查核心人设文件是否都存在
    const agentsMdExists = await this.fileExists(
      path.join(workspaceDir, 'AGENTS.md'),
    );
    const soulMdExists = await this.fileExists(
      path.join(workspaceDir, 'SOUL.md'),
    );
    const userMdExists = await this.fileExists(
      path.join(workspaceDir, 'USER.md'),
    );

    // 任一文件不存在则需要部署
    return !(agentsMdExists && soulMdExists && userMdExists);
  }

  /** 执行部署流程 */
  async deploy(options?: { force?: boolean }): Promise<DeployResult> {
    const workspaceDir = await this.getWorkspaceDir();
    const writtenFiles: string[] = [];

    try {
      this.currentStatus = DeployStatus.DEPLOYING;

      // 检查是否需要部署（非强制模式）
      if (!options?.force && !(await this.needsDeployment())) {
        this.currentStatus = DeployStatus.DEPLOYED;
        return {
          success: true,
          status: DeployStatus.DEPLOYED,
          writtenFiles: [],
        };
      }

      // 获取配置（目标目录由 FileGenerator 内部统一解析到 OpenClaw workspace）
      const config = ConfigService.getInstance().getConfig();

      // 调用 FileGenerator.ensureFiles 生成人设文件
      const writeResult: WriteResult = await FileGenerator.ensureFiles(config);

      if (!writeResult.success) {
        this.currentStatus = DeployStatus.FAILED;
        return {
          success: false,
          status: DeployStatus.FAILED,
          writtenFiles: [],
          error: writeResult.error || '生成人设文件失败',
        };
      }

      writtenFiles.push(...writeResult.written);

      /** 同步性格文件到 aiRuntime 性格文件夹（复用已生成的内容） */
      try {
        const syncResult = await PersonalitySyncService.getInstance().sync(
          config,
          writeResult.files,
        );
        if (syncResult.success) {
          writtenFiles.push(...syncResult.writtenFiles);
        }
      } catch {
        /* 性格同步失败不阻塞主部署流程 */
      }

      /** 同步 Agent 身份元数据到 OpenClaw 配置（已绑定 Agent 时，IDENTITY.md 内容保持一致） */
      if (config.agentId) {
        try {
          const theme = buildIdentityTheme(config.userName, config.personality);
          const snapshot = await listAgentsSnapshot();
          const agent = snapshot.agents.find((a) => a.id === config.agentId);
          const currentName = agent?.identity?.name;
          const currentTheme = agent?.identity?.theme;
          /* 仅当 identity 实际变化时同步，避免每次部署都重写 openclaw.json 与 IDENTITY.md */
          if (
            !agent ||
            currentName !== config.petName ||
            currentTheme !== theme
          ) {
            await updateAgentConfig({
              agentId: config.agentId,
              identity: { name: config.petName, theme },
            });
          }
        } catch {
          /* Agent 身份同步失败不阻塞主部署流程 */
        }
      }

      // 从 AI_KK_SKILLS_PATH 复制 desktop-bridge.js 到工作目录
      const sourceBridgePath = path.join(
        AI_KK_SKILLS_PATH,
        'desktop-bridge.js',
      );
      const targetBridgePath = path.join(workspaceDir, 'desktop-bridge.js');

      if (await this.fileExists(sourceBridgePath)) {
        await fs.copyFile(sourceBridgePath, targetBridgePath);
        writtenFiles.push(targetBridgePath);
      }

      // 创建 memory/ 目录
      const memoryDir = path.join(workspaceDir, 'memory');
      await fs.mkdir(memoryDir, { recursive: true });

      // 写入 .aikk-deployed 标记文件
      const markerPath = await this.getDeployMarkerPath();
      await fs.writeFile(markerPath, new Date().toISOString(), 'utf-8');
      writtenFiles.push(markerPath);

      this.currentStatus = DeployStatus.DEPLOYED;

      return {
        success: true,
        status: DeployStatus.DEPLOYED,
        writtenFiles,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      this.currentStatus = DeployStatus.FAILED;

      return {
        success: false,
        status: DeployStatus.FAILED,
        writtenFiles,
        error: errorMessage,
      };
    }
  }

  /** 获取当前部署状态 */
  async getDeployStatus(): Promise<{
    status: DeployStatus;
    workspaceDir: string;
    hasMarker: boolean;
    hasAgentsMd: boolean;
    hasSoulMd: boolean;
    hasUserMd: boolean;
    hasMemoryDir: boolean;
  }> {
    const workspaceDir = await this.getWorkspaceDir();

    const [
      hasMarker,
      hasAgentsMd,
      hasSoulMd,
      hasUserMd,
      hasMemoryDir,
    ] = await Promise.all([
      this.fileExists(await this.getDeployMarkerPath()),
      this.fileExists(path.join(workspaceDir, 'AGENTS.md')),
      this.fileExists(path.join(workspaceDir, 'SOUL.md')),
      this.fileExists(path.join(workspaceDir, 'USER.md')),
      this.fileExists(path.join(workspaceDir, 'memory')),
    ]);

    // 根据标记文件判断部署状态
    let status: DeployStatus = this.currentStatus;
    if (hasMarker) {
      status = DeployStatus.DEPLOYED;
    } else if (
      hasAgentsMd &&
      hasSoulMd &&
      hasUserMd &&
      hasMemoryDir
    ) {
      status = DeployStatus.DEPLOYED;
    } else {
      status = DeployStatus.NOT_DEPLOYED;
    }

    return {
      status,
      workspaceDir,
      hasMarker,
      hasAgentsMd,
      hasSoulMd,
      hasUserMd,
      hasMemoryDir,
    };
  }
}
