import fs from 'node:fs/promises';
import path from 'node:path';
import type { AIKKConfig, GeneratedFiles } from '../../../../types/ai/aikkTypes';
import { PERSONALITY_FOLDER_PATH } from '../../../../../../config/folderAssets';
import { FileGenerator } from './fileGenerator';

/** 性格同步结果 */
interface PersonalitySyncResult {
  /** 是否同步成功 */
  success: boolean;
  /** 已写入的文件路径列表 */
  writtenFiles: string[];
  /** 错误信息 */
  error?: string;
}

/**
 * 性格同步服务
 * 将 AIKK 部署生成的性格文件（SOUL.md / AGENTS.md / USER.md）同步到 aiRuntime 性格文件夹
 * aiRuntime 每次对话时读取这些文件用于规范模型回复风格
 */
export class PersonalitySyncService {
  /** 获取单例实例 */
  static getInstance(): PersonalitySyncService {
    if (!PersonalitySyncService.instance) {
      PersonalitySyncService.instance = new PersonalitySyncService();
    }
    return PersonalitySyncService.instance;
  }

  private static instance: PersonalitySyncService;

  /** 同步性格文件到 aiRuntime 性格文件夹 */
  async sync(
    config: AIKKConfig,
    files?: GeneratedFiles,
  ): Promise<PersonalitySyncResult> {
    const writtenFiles: string[] = [];

    try {
      /** 确保性格文件夹存在 */
      await fs.mkdir(PERSONALITY_FOLDER_PATH, { recursive: true });

      /** 复用已生成的文件内容，或按需重新生成 */
      const generated = files ?? FileGenerator.generate(config);

      /** 写入 SOUL.md（核心人设：性格特质/说话风格/示例对话） */
      const soulPath = path.join(PERSONALITY_FOLDER_PATH, 'SOUL.md');
      await fs.writeFile(soulPath, generated.soulMd, 'utf-8');
      writtenFiles.push(soulPath);

      /** 写入 AGENTS.md（操作规则/回复规则/语音播报规则） */
      const agentsPath = path.join(PERSONALITY_FOLDER_PATH, 'AGENTS.md');
      await fs.writeFile(agentsPath, generated.agentsMd, 'utf-8');
      writtenFiles.push(agentsPath);

      /** 写入 USER.md（用户偏好：称呼方式等） */
      const userPath = path.join(PERSONALITY_FOLDER_PATH, 'USER.md');
      await fs.writeFile(userPath, generated.userMd, 'utf-8');
      writtenFiles.push(userPath);

      /** 写入 meta.json（元数据：预设/自定义描述/宠物名/用户名/更新时间） */
      const metaPath = path.join(PERSONALITY_FOLDER_PATH, 'meta.json');
      const meta = {
        preset: config.personality?.preset ?? 'professional',
        customDescription: config.personality?.customDescription ?? '',
        petName: config.petName ?? '',
        userName: config.userName ?? '',
        updatedAt: new Date().toISOString(),
      };
      await fs.writeFile(metaPath, JSON.stringify(meta, null, 2), 'utf-8');
      writtenFiles.push(metaPath);

      return { success: true, writtenFiles };
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      return { success: false, writtenFiles, error: errorMessage };
    }
  }

  /** 读取性格文件夹中的所有性格文件内容 */
  async load(): Promise<{
    soulMd: string;
    agentsMd: string;
    userMd: string;
  } | null> {
    try {
      const soulPath = path.join(PERSONALITY_FOLDER_PATH, 'SOUL.md');
      const agentsPath = path.join(PERSONALITY_FOLDER_PATH, 'AGENTS.md');
      const userPath = path.join(PERSONALITY_FOLDER_PATH, 'USER.md');

      const [soulMd, agentsMd, userMd] = await Promise.all([
        fs.readFile(soulPath, 'utf-8'),
        fs.readFile(agentsPath, 'utf-8'),
        fs.readFile(userPath, 'utf-8'),
      ]);

      return { soulMd, agentsMd, userMd };
    } catch {
      /** 性格文件不存在或读取失败时返回 null，aiRuntime 将使用默认 prompt */
      return null;
    }
  }
}
