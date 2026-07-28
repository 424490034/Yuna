// info 翻译历史记录服务 — 基于 JSON 文件存储
// info 存储路径: userData/translate-history.json
import { readFile, writeFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import { join, dirname } from 'path';
import { app } from 'electron';
import { aiLogger } from '../../logger';
import { v4 as uuidv4 } from 'uuid';

// info 翻译历史记录
export interface TranslateHistoryItem {
  id: string;
  sourceText: string;
  targetText: string;
  sourceLanguage: string;
  targetLanguage: string;
  createdAt: string;
}

// info 历史记录存储路径
function getHistoryFilePath(): string {
  const userDataPath = app.getPath('userData');
  return join(userDataPath, 'translate-history.json');
}

// info 历史记录服务
export class TranslateHistoryService {
  private cache: TranslateHistoryItem[] | null = null;

  // info 读取所有历史记录
  async list(): Promise<TranslateHistoryItem[]> {
    if (this.cache) return this.cache;

    try {
      const filePath = getHistoryFilePath();
      const dir = dirname(filePath);
      if (!existsSync(dir)) {
        await mkdir(dir, { recursive: true });
      }
      if (!existsSync(filePath)) {
        this.cache = [];
        return this.cache;
      }
      const data = await readFile(filePath, 'utf-8');
      this.cache = JSON.parse(data) as TranslateHistoryItem[];
      return this.cache;
    } catch (error) {
      aiLogger.error(`[TranslateHistoryService] 读取历史记录失败: ${String(error)}`);
      this.cache = [];
      return this.cache;
    }
  }

  // info 添加历史记录
  async add(item: Omit<TranslateHistoryItem, 'id' | 'createdAt'>): Promise<TranslateHistoryItem> {
    const records = await this.list();
    const newItem: TranslateHistoryItem = {
      id: uuidv4(),
      ...item,
      createdAt: new Date().toISOString(),
    };
    records.unshift(newItem);

    // info 限制最多 200 条，超出删除最旧的
    if (records.length > 200) {
      records.splice(200);
    }

    this.cache = records;
    await this.save(records);
    return newItem;
  }

  // info 删除单条历史记录
  async delete(id: string): Promise<boolean> {
    const records = await this.list();
    const index = records.findIndex((r) => r.id === id);
    if (index === -1) return false;
    records.splice(index, 1);
    this.cache = records;
    await this.save(records);
    return true;
  }

  // info 清空所有历史记录
  async clear(): Promise<void> {
    this.cache = [];
    await this.save([]);
  }

  // info 持久化到文件
  private async save(records: TranslateHistoryItem[]): Promise<void> {
    try {
      const filePath = getHistoryFilePath();
      const dir = dirname(filePath);
      if (!existsSync(dir)) {
        await mkdir(dir, { recursive: true });
      }
      await writeFile(filePath, JSON.stringify(records, null, 2), 'utf-8');
    } catch (error) {
      aiLogger.error(`[TranslateHistoryService] 保存历史记录失败: ${String(error)}`);
    }
  }
}

// info 单例
export const translateHistoryService = new TranslateHistoryService();