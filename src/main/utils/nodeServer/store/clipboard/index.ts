import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CLIPBOARD_IMAGE_PATH } from '../../../../config/folderAssets';
import { StoreStorageKey } from '../../../../consts';
import { ListModel } from '../listModel';

export type ClipboardType = 'text' | 'image' | 'file';

export type ClipboardStatus = 'active' | 'partial' | 'missing' | 'corrupt';

export type ClipboardPayloadItem = {
  id: string;
  type: ClipboardType;
  content: string;
  timestamp: number;
  description?: string;
  attachmentPath?: string;
  metaJson?: string;
};

export type ClipboardRecord = ClipboardPayloadItem & {
  fingerprint: string;
  status: ClipboardStatus;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
};

const ClipboardMaxAge = 7 * 24 * 60 * 60 * 1000;
const ClipboardImageFileExtension = '.png';

const isManagedAttachmentPath = (filePath?: string): filePath is string => {
  if (!filePath || path.extname(filePath) !== ClipboardImageFileExtension) {
    return false;
  }

  const relativePath = path.relative(CLIPBOARD_IMAGE_PATH, filePath);
  return Boolean(relativePath) && !relativePath.startsWith('..') && !path.isAbsolute(relativePath);
};

const parseFilePaths = (content: string): string[] => {
  try {
    const value: unknown = JSON.parse(content);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is string => typeof item === 'string');
  } catch {
    return [];
  }
};

const getFileStatus = (content: string): ClipboardStatus => {
  const filePaths = parseFilePaths(content);

  if (!filePaths.length) {
    return 'missing';
  }

  const validCount = filePaths.filter((filePath) =>
    fs.existsSync(filePath),
  ).length;
  if (validCount === 0) return 'missing';
  if (validCount !== filePaths.length) return 'partial';

  return 'active';
};

const getImageStatus = (attachmentPath?: string): ClipboardStatus => {
  if (!attachmentPath) return 'missing';
  if (!fs.existsSync(attachmentPath)) return 'missing';

  const buffer = fs.readFileSync(attachmentPath);
  if (buffer.length === 0) return 'corrupt';

  return 'active';
};

class ClipboardStoreClass extends ListModel {
  modelKey = StoreStorageKey.ClipboardHistoryStore;

  constructor() {
    super();
    this.registerSqlCreate(async () => {
      await this.init();
    });
  }

  private async init() {
    await this.create({
      name: this.modelKey,
      callback: (table) => {
        table.string('id').primary();
        table.string('type').notNullable();
        table.string('fingerprint').notNullable();
        table.text('content').notNullable();
        table.integer('timestamp').notNullable();
        table.text('description').nullable();
        table.string('status').notNullable();
        table.integer('createdAt').notNullable();
        table.integer('updatedAt').notNullable();
        table.integer('expiresAt').notNullable();
        table.text('attachmentPath').nullable();
        table.text('metaJson').nullable();
      },
      columns: [
        {
          name: this.modelKey,
          columnName: 'type',
          type: 'varchar',
          nullable: false,
          definition: (table) => {
            table.string('type').notNullable().defaultTo('text');
          },
        },
        {
          name: this.modelKey,
          columnName: 'fingerprint',
          type: 'varchar',
          nullable: false,
          definition: (table) => {
            table.string('fingerprint').notNullable().defaultTo('');
          },
        },
        {
          name: this.modelKey,
          columnName: 'content',
          type: 'text',
          nullable: false,
          definition: (table) => {
            table.text('content').notNullable().defaultTo('');
          },
        },
        {
          name: this.modelKey,
          columnName: 'timestamp',
          type: 'integer',
          nullable: false,
          definition: (table) => {
            table.integer('timestamp').notNullable().defaultTo(0);
          },
        },
        {
          name: this.modelKey,
          columnName: 'description',
          type: 'text',
          nullable: true,
          definition: (table) => {
            table.text('description').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'status',
          type: 'varchar',
          nullable: false,
          definition: (table) => {
            table.string('status').notNullable().defaultTo('active');
          },
        },
        {
          name: this.modelKey,
          columnName: 'createdAt',
          type: 'integer',
          nullable: false,
          definition: (table) => {
            table.integer('createdAt').notNullable().defaultTo(0);
          },
        },
        {
          name: this.modelKey,
          columnName: 'updatedAt',
          type: 'integer',
          nullable: false,
          definition: (table) => {
            table.integer('updatedAt').notNullable().defaultTo(0);
          },
        },
        {
          name: this.modelKey,
          columnName: 'expiresAt',
          type: 'integer',
          nullable: false,
          definition: (table) => {
            table.integer('expiresAt').notNullable().defaultTo(0);
          },
        },
        {
          name: this.modelKey,
          columnName: 'attachmentPath',
          type: 'text',
          nullable: true,
          definition: (table) => {
            table.text('attachmentPath').nullable();
          },
        },
        {
          name: this.modelKey,
          columnName: 'metaJson',
          type: 'text',
          nullable: true,
          definition: (table) => {
            table.text('metaJson').nullable();
          },
        },
      ],
    });
  }

  public async queryAll(): Promise<ClipboardRecord[]> {
    const data = await this.querySql<ClipboardRecord>({
      name: this.modelKey,
      page: 1,
      pageSize: 50000,
      orderBy: ['createdAt', 'desc'],
    });

    return data.list.map((item) => this.hydrateRecord(item));
  }

  public async queryActive(): Promise<ClipboardRecord[]> {
    const now = +new Date();
    const data = await this.querySql<ClipboardRecord>({
      name: this.modelKey,
      page: 1,
      pageSize: 50000,
      where: ['expiresAt', '>=', now],
      orderBy: ['createdAt', 'desc'],
    });

    return data.list.map((item) => this.hydrateRecord(item));
  }

  public async save(
    item: ClipboardPayloadItem,
    attachmentPath?: string,
    metaJson?: string,
  ): Promise<void> {
    const now = +new Date();
    const createdAt = item.timestamp;
    const expiresAt = createdAt + ClipboardMaxAge;
    const fingerprint = this.buildFingerprint(item);
    const storedContent =
      item.type === 'image' && attachmentPath ? '' : item.content;

    if (
      item.type === 'image' &&
      attachmentPath &&
      item.content.startsWith('data:image/')
    ) {
      const base64Index = item.content.indexOf(',');
      const base64Data =
        base64Index >= 0 ? item.content.slice(base64Index + 1) : '';
      if (base64Data.length > 0) {
        fs.writeFileSync(attachmentPath, Buffer.from(base64Data, 'base64'));
      }
    }

    const status = this.resolveStatus(item, attachmentPath);

    await this.insertSql<ClipboardRecord>({
      name: this.modelKey,
      data: {
        ...item,
        content: storedContent,
        attachmentPath,
        metaJson,
        fingerprint,
        status,
        createdAt,
        updatedAt: now,
        expiresAt,
      },
    });
  }

  public async clearExpiredRecords() {
    const now = +new Date();
    const expired = await this.querySql<ClipboardRecord>({
      name: this.modelKey,
      page: 1,
      pageSize: 50000,
      where: ['expiresAt', '<', now],
      orderBy: ['createdAt', 'desc'],
    });

    for (let index = 0; index < expired.list.length; index += 1) {
      const item = expired.list[index];
      if (
        isManagedAttachmentPath(item.attachmentPath) &&
        fs.existsSync(item.attachmentPath) &&
        fs.statSync(item.attachmentPath).isFile()
      ) {
        fs.unlinkSync(item.attachmentPath);
      }
      await this.deleteSql({
        name: this.modelKey,
        where: ['id', item.id],
      });
    }
  }

  public async pruneOrphanAttachments(baseDir: string) {
    if (!fs.existsSync(baseDir)) {
      return;
    }

    const records = await this.queryAll();
    const attachmentPaths = new Set(
      records
        .map((item) => item.attachmentPath)
        .filter(
          (value): value is string =>
            typeof value === 'string' && value.length > 0,
        ),
    );

    const files = fs.readdirSync(baseDir);
    for (let index = 0; index < files.length; index += 1) {
      const filePath = path.join(baseDir, files[index]);
      if (
        isManagedAttachmentPath(filePath) &&
        !attachmentPaths.has(filePath) &&
        fs.existsSync(filePath) &&
        fs.statSync(filePath).isFile()
      ) {
        fs.unlinkSync(filePath);
      }
    }
  }

  public hydrateRecord(item: ClipboardRecord): ClipboardRecord {
    if (item.type === 'image') {
      const imageStatus = getImageStatus(item.attachmentPath);
      if (imageStatus !== 'active') {
        return {
          ...item,
          status: imageStatus,
        };
      }

      const buffer = fs.readFileSync(item.attachmentPath as string);
      return {
        ...item,
        content: `data:image/png;base64,${buffer.toString('base64')}`,
        status: 'active',
      };
    }

    if (item.type === 'file') {
      return {
        ...item,
        status: getFileStatus(item.content),
      };
    }

    return {
      ...item,
      status: 'active',
    };
  }

  public buildFingerprint(item: ClipboardPayloadItem): string {
    return createHash('sha256')
      .update(`${item.type}:${item.content}`)
      .digest('hex');
  }

  public resolveStatus(
    item: ClipboardPayloadItem,
    attachmentPath?: string,
  ): ClipboardStatus {
    if (item.type === 'file') {
      return getFileStatus(item.content);
    }

    if (item.type === 'image') {
      return getImageStatus(attachmentPath);
    }

    return 'active';
  }

  public buildImageAttachmentPath(baseDir: string, id: string): string {
    return path.join(baseDir, `${id}${ClipboardImageFileExtension}`);
  }
}

export const ClipboardStore = new ClipboardStoreClass();
