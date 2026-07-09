import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';
import {
  RecordingConfigModel,
  RecordingHistoryModel,
} from '../../types/wallpaper/recording';
import { ensureFileExists, unlinkFile } from '../../../node/utils';
import path from 'path';
import fs from 'fs';
import { RECORDING_PATH } from '../../../../config/folderAssets';

class RecordingStoreClass extends ListModel {
  // info 存储键
  modelConfigKey = StoreStorageKey.RecordingConfigStore;
  // info 存储键
  modelHistoryKey = StoreStorageKey.RecordingHistoryStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
      await this.cleanupOrphanFiles();
    });
  }

  // info 初始化录音数据表
  async init() {
    await this.create({
      name: this.modelConfigKey,
      callback: (table) => {
        table.increments('id').primary();
        table.integer('microphoneEnabled').notNullable().defaultTo(1);
        table.integer('systemAudioEnabled').notNullable().defaultTo(1);
        table.integer('createTime').notNullable();
        table.integer('updateTime').notNullable();
      },
    });

    await this.create({
      name: this.modelHistoryKey,
      callback: (table) => {
        table.increments('id').primary();
        table.string('title').notNullable();
        table.string('filePath').notNullable();
        table.string('fileName').notNullable();
        table.integer('duration').notNullable();
        table.integer('fileSize').notNullable();
        table.string('mimeType').notNullable();
        table.string('audioSource').notNullable();
        table.integer('pausedCount').notNullable().defaultTo(0);
        table.integer('createTime').notNullable();
        table.integer('updateTime').notNullable();
        table.index(['createTime'], 'idx_recording_history_create_time');
      },
    });
  }

  // info 查询或创建默认配置
  async queryConfig(): Promise<RecordingConfigModel> {
    const result = await this.querySql<RecordingConfigModel>({
      name: this.modelConfigKey,
      page: 1,
      pageSize: 1,
    });

    if (result.list.length > 0) {
      return result.list[0];
    }

    const now = +new Date();
    await this.insertSql<Omit<RecordingConfigModel, 'id'>>({
      name: this.modelConfigKey,
      data: {
        microphoneEnabled: 1,
        systemAudioEnabled: 1,
        createTime: now,
        updateTime: now,
      },
    });

    const created = await this.querySql<RecordingConfigModel>({
      name: this.modelConfigKey,
      page: 1,
      pageSize: 1,
    });

    return created.list[0];
  }

  // info 更新默认配置
  async updateConfig(
    data: Partial<Omit<RecordingConfigModel, 'id' | 'createTime' | 'updateTime'>>,
  ): Promise<RecordingConfigModel> {
    const current = await this.queryConfig();

    await this.updateSql<Partial<Omit<RecordingConfigModel, 'id'>>>({
      name: this.modelConfigKey,
      id: current.id,
      data: {
        ...data,
        updateTime: +new Date(),
      },
    });

    return await this.queryConfig();
  }

  // info 查询录音列表
  async queryHistory(page: number, pageSize: number) {
    return await this.querySql<RecordingHistoryModel>({
      name: this.modelHistoryKey,
      page,
      pageSize,
      orderBy: ['createTime', 'desc'],
    });
  }

  // info 新增录音记录
  async createHistory(data: Omit<RecordingHistoryModel, 'id' | 'createTime' | 'updateTime'>) {
    const now = +new Date();
    await ensureFileExists(data.filePath, false);

    await this.insertSql<Omit<RecordingHistoryModel, 'id'>>({
      name: this.modelHistoryKey,
      data: {
        ...data,
        createTime: now,
        updateTime: now,
      },
    });

    return await this.queryHistory(1, 20);
  }

  // info 删除录音记录
  async deleteHistory(id: number) {
    const current = await this.getSqlById<RecordingHistoryModel>({
      name: this.modelHistoryKey,
      id,
    });

    if (current?.filePath) {
      await unlinkFile(current.filePath);
    }

    await this.deleteSql({
      name: this.modelHistoryKey,
      id,
    });

    await this.cleanupOrphanFiles();
  }

  // info 清理无效文件
  async cleanupOrphanFiles() {
    if (!fs.existsSync(RECORDING_PATH)) {
      return;
    }

    const result = await this.querySql<RecordingHistoryModel>({
      name: this.modelHistoryKey,
      page: 1,
      pageSize: 10000,
    });

    const recordedFiles = new Set(result.list.map((item) => item.filePath));
    const files = fs.readdirSync(RECORDING_PATH, { withFileTypes: true });

    for (const file of files) {
      if (!file.isFile()) {
        continue;
      }

      const fullPath = path.join(RECORDING_PATH, file.name);
      if (!recordedFiles.has(fullPath)) {
        await unlinkFile(fullPath);
      }
    }
  }
}

export const RecordingStore = new RecordingStoreClass();
