import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import { StoreStorageKey } from '../../../../consts';
import {
  DefaultDLNAUploadConfig,
  DLNAUploadConfigType,
} from '../../types';
import { assignIfNotExists } from '../../utils/assignIfNotExists';
import { ListModel } from '../listModel';

class DLNAUploadConfigStoreClass extends ListModel {
  modelKey = StoreStorageKey.DLNAUploadConfigStore;

  constructor() {
    super();
    this.init();
  }

  public init() {
    const config = this.getDLNAUploadConfig();
    const defaultUploadDir = this.getDefaultUploadDir();

    if (!config) {
      this.updateDLNAUploadConfigStore({
        ...DefaultDLNAUploadConfig,
        uploadDir: defaultUploadDir,
        createTime: +new Date(),
        updateTime: +new Date(),
      });
      this.ensureUploadDir(defaultUploadDir);
      return;
    }

    const mergedConfig = assignIfNotExists(
      {
        ...DefaultDLNAUploadConfig,
        uploadDir: defaultUploadDir,
        createTime: +new Date(),
        updateTime: +new Date(),
      },
      config,
    );
    const uploadDir = this.normalizeUploadDir(mergedConfig.uploadDir);

    this.ensureUploadDir(uploadDir);
    this.updateDLNAUploadConfigStore({
      ...mergedConfig,
      uploadDir,
      maxFileSizeMB: this.normalizeMaxFileSizeMB(mergedConfig.maxFileSizeMB),
    });
  }

  public query(): DLNAUploadConfigType {
    const config = this.getDLNAUploadConfig();
    const uploadDir = this.normalizeUploadDir(config?.uploadDir);
    const maxFileSizeMB = this.normalizeMaxFileSizeMB(config?.maxFileSizeMB);

    this.ensureUploadDir(uploadDir);

    if (!config || config.uploadDir !== uploadDir || config.maxFileSizeMB !== maxFileSizeMB) {
      const nextConfig: DLNAUploadConfigType = {
        ...DefaultDLNAUploadConfig,
        ...config,
        uploadDir,
        maxFileSizeMB,
        createTime: config?.createTime ?? +new Date(),
        updateTime: +new Date(),
      };
      this.updateDLNAUploadConfigStore(nextConfig);
      return nextConfig;
    }

    return {
      ...config,
      uploadDir,
      maxFileSizeMB,
    } as DLNAUploadConfigType;
  }

  public update(data: Partial<DLNAUploadConfigType>): DLNAUploadConfigType {
    const current = this.query();
    const uploadDir = this.normalizeUploadDir(data.uploadDir ?? current.uploadDir);
    const maxFileSizeMB = this.normalizeMaxFileSizeMB(
      data.maxFileSizeMB ?? current.maxFileSizeMB,
    );

    const nextConfig: DLNAUploadConfigType = {
      ...current,
      ...data,
      uploadDir,
      maxFileSizeMB,
      createTime: current.createTime ?? +new Date(),
      updateTime: +new Date(),
    };

    this.ensureUploadDir(uploadDir);
    this.updateDLNAUploadConfigStore(nextConfig);
    return nextConfig;
  }

  private normalizeUploadDir(uploadDir?: string) {
    const resolvedDir = uploadDir?.trim() ? uploadDir.trim() : this.getDefaultUploadDir();
    return path.resolve(resolvedDir);
  }

  private normalizeMaxFileSizeMB(maxFileSizeMB?: number) {
    if (typeof maxFileSizeMB !== 'number' || Number.isNaN(maxFileSizeMB) || maxFileSizeMB <= 0) {
      return DefaultDLNAUploadConfig.maxFileSizeMB ?? 3000;
    }

    return Math.floor(maxFileSizeMB);
  }

  private getDefaultUploadDir() {
    return path.join(app.getPath('downloads'), 'yuanShareFile');
  }

  private ensureUploadDir(uploadDir: string) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }

  private updateDLNAUploadConfigStore(config: DLNAUploadConfigType) {
    this.setStore<DLNAUploadConfigType>(this.modelKey, config);
  }

  private getDLNAUploadConfig(): DLNAUploadConfigType | undefined {
    return this.getStore<DLNAUploadConfigType>(this.modelKey);
  }
}

export const DLNAUploadConfigStore = new DLNAUploadConfigStoreClass();
