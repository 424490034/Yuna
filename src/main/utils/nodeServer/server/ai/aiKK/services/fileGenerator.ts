import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AIKKConfig,
  GeneratedFiles,
  WriteResult,
} from '../../../../types/ai/aikkTypes';
import { AI_KK_SKILLS_PATH } from '../../../../../../config/config';
import { expandPath } from '../../../../../openclaw/utils/paths';
import { generateAgentsMd } from '../generators/agentsMd';
import { generateSoulMd } from '../generators/soulMd';
import { generateUserMd } from '../generators/userMd';
import { generateHeartbeatMd } from '../generators/heartbeatMd';
import { generateIdentityMd } from '../generators/identityMd';
import { resolveAiKKWorkspaceDir } from './workspaceResolver';

/** 文件生成服务 */
export class FileGenerator {
  /** 生成所有文件内容 */
  static generate(config: AIKKConfig): GeneratedFiles {
    return {
      agentsMd: generateAgentsMd(
        config.petName,
        config.userName,
        config.personality,
      ),
      soulMd: generateSoulMd(
        config.petName,
        config.userName,
        config.personality,
      ),
      userMd: generateUserMd(config.userName),
      heartbeatMd: generateHeartbeatMd(),
      identityMd: generateIdentityMd(
        config.petName,
        config.userName,
        config.personality,
      ),
    };
  }

  /** 检查文件是否存在 */
  private static async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  /** 备份文件 */
  private static async backupFile(filePath: string): Promise<void> {
    if (await this.fileExists(filePath)) {
      const backupPath = `${filePath}.backup-${Date.now()}`;
      await fs.copyFile(filePath, backupPath);
    }
  }

  /** 写入文件到磁盘 */
  static async writeFiles(
    config: AIKKConfig,
    options?: { overwrite?: boolean; backup?: boolean },
  ): Promise<WriteResult> {
    /* 目标目录解析为 OpenClaw workspace（Gateway 引导文件读取目录） */
    const targetDir = await resolveAiKKWorkspaceDir(config);
    const written: string[] = [];

    try {
      await fs.mkdir(targetDir, { recursive: true });

      const files = this.generate(config);

      // AGENTS.md - 每次覆写（包含语音播报规则等依赖配置的内容）
      const agentsPath = path.join(targetDir, 'AGENTS.md');
      if (options?.backup) {
        await this.backupFile(agentsPath);
      }
      await fs.writeFile(agentsPath, files.agentsMd, 'utf-8');
      written.push(agentsPath);

      // SOUL.md - 每次覆写（包含 petName、userName、性格等动态变量）
      const soulPath = path.join(targetDir, 'SOUL.md');
      if (options?.backup) {
        await this.backupFile(soulPath);
      }
      await fs.writeFile(soulPath, files.soulMd, 'utf-8');
      written.push(soulPath);

      // USER.md - 每次覆写（包含 userName 动态变量）
      const userPath = path.join(targetDir, 'USER.md');
      if (options?.backup) {
        await this.backupFile(userPath);
      }
      await fs.writeFile(userPath, files.userMd, 'utf-8');
      written.push(userPath);

      // HEARTBEAT.md - 仅首次创建或强制覆写（纯静态内容）
      const heartbeatPath = path.join(targetDir, 'HEARTBEAT.md');
      if (options?.overwrite || !(await this.fileExists(heartbeatPath))) {
        await fs.writeFile(heartbeatPath, files.heartbeatMd, 'utf-8');
        written.push(heartbeatPath);
      }

      // IDENTITY.md - 每次覆写（包含 petName、性格等动态变量，OpenClaw 身份文件）
      const identityPath = path.join(targetDir, 'IDENTITY.md');
      if (options?.backup) {
        await this.backupFile(identityPath);
      }
      await fs.writeFile(identityPath, files.identityMd, 'utf-8');
      written.push(identityPath);

      // memory/ 目录
      const memoryDir = path.join(targetDir, 'memory');
      await fs.mkdir(memoryDir, { recursive: true });

      return {
        success: true,
        files,
        written,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      return {
        success: false,
        files: {} as GeneratedFiles,
        written,
        error: errorMessage,
      };
    }
  }

  /** 获取已存在的文件列表 */
  static async getExistingFiles(targetDir?: string): Promise<string[]> {
    /* 展开 ~ 为用户主目录，防止创建字面量 ~ 文件夹 */
    const dir = expandPath(targetDir || AI_KK_SKILLS_PATH);
    const files: string[] = [];

    try {
      const entries = await fs.readdir(dir);
      for (const entry of entries) {
        const filePath = path.join(dir, entry);
        const stat = await fs.stat(filePath);
        if (stat.isFile() && entry.endsWith('.md')) {
          files.push(filePath);
        }
      }
    } catch {
      // 目录不存在
    }

    return files;
  }

  /** 确保文件存在并根据最新配置生成（AGENTS/SOUL/USER/IDENTITY 跟随配置变化） */
  static async ensureFiles(config: AIKKConfig): Promise<WriteResult> {
    /* 目标目录解析为 OpenClaw workspace（Gateway 引导文件读取目录） */
    const targetDir = await resolveAiKKWorkspaceDir(config);
    const written: string[] = [];

    try {
      await fs.mkdir(targetDir, { recursive: true });

      const files = this.generate(config);

      // AGENTS.md - 每次覆写（包含语音播报规则等依赖配置的内容）
      const agentsPath = path.join(targetDir, 'AGENTS.md');
      await fs.writeFile(agentsPath, files.agentsMd, 'utf-8');
      written.push(agentsPath);

      // SOUL.md - 每次覆写（包含 petName、userName、性格等动态变量）
      const soulPath = path.join(targetDir, 'SOUL.md');
      await fs.writeFile(soulPath, files.soulMd, 'utf-8');
      written.push(soulPath);

      // USER.md - 每次覆写（包含 userName 动态变量）
      const userPath = path.join(targetDir, 'USER.md');
      await fs.writeFile(userPath, files.userMd, 'utf-8');
      written.push(userPath);

      // HEARTBEAT.md - 仅首次创建（纯静态内容）
      const heartbeatPath = path.join(targetDir, 'HEARTBEAT.md');
      if (!(await this.fileExists(heartbeatPath))) {
        await fs.writeFile(heartbeatPath, files.heartbeatMd, 'utf-8');
        written.push(heartbeatPath);
      }

      // IDENTITY.md - 每次覆写（包含 petName、性格等动态变量，OpenClaw 身份文件）
      const identityPath = path.join(targetDir, 'IDENTITY.md');
      await fs.writeFile(identityPath, files.identityMd, 'utf-8');
      written.push(identityPath);

      // memory/ 目录
      const memoryDir = path.join(targetDir, 'memory');
      await fs.mkdir(memoryDir, { recursive: true });

      return {
        success: true,
        files,
        written,
      };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      return {
        success: false,
        files: {} as GeneratedFiles,
        written,
        error: errorMessage,
      };
    }
  }
}
