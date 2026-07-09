import fs from 'node:fs/promises';
import path from 'node:path';
import type { AIKKConfig, WriteResult } from '../../../../types/ai/aikkTypes';
import { DeployStatus } from '../../../../types/ai/aikkTypes';
import type { DeployResult } from '../../../../types/ai/aikkTypes';
import { AI_KK_SKILLS_PATH } from '../../../../../../config/config';
import { listAgentsSnapshot } from '../../../../../openclaw/utils/agent-config';
import { expandPath } from '../../../../../openclaw/utils/paths';
import { ConfigService } from './configService';
import { FileGenerator } from './fileGenerator';
import { PersonalitySyncService } from './personalitySyncService';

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

  /** 获取工作目录路径（优先使用 agentDir，其次 workspaceDir，最后默认路径） */
  private async getWorkspaceDir(): Promise<string> {
    const config = ConfigService.getInstance().getConfig();
    /* 当配置了 agentId 时，从 Agent 快照中获取对应的 agentDir */
    if (config.agentId) {
      try {
        const snapshot = await listAgentsSnapshot();
        const agent = snapshot.agents.find((a) => a.id === config.agentId);
        if (agent) {
          /* 展开 ~ 为用户主目录，防止创建字面量 ~ 文件夹 */
          return expandPath(agent.agentDir);
        }
      } catch {
        /* Agent 快照获取失败，回退到默认路径 */
      }
    }
    /* workspaceDir 可能包含 ~ 前缀，需要展开 */
    const rawDir = config.workspaceDir || AI_KK_SKILLS_PATH;
    return expandPath(rawDir);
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

      // 获取配置，并确保 workspaceDir 指向解析后的路径（可能是 agentDir）
      const config = ConfigService.getInstance().getConfig();
      const configWithDir: AIKKConfig = { ...config, workspaceDir };

      // 调用 FileGenerator.ensureFiles 生成人设文件
      const writeResult: WriteResult =
        await FileGenerator.ensureFiles(configWithDir);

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
          configWithDir,
          writeResult.files,
        );
        if (syncResult.success) {
          writtenFiles.push(...syncResult.writtenFiles);
        }
      } catch {
        /* 性格同步失败不阻塞主部署流程 */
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
