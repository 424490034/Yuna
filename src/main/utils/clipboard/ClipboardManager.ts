import Store from 'electron-store';
import { clipboard, nativeImage } from 'electron';
import { readClipboardImageBuffer } from './clipboardW3c';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CLIPBOARD_IMAGE_PATH } from '../../config/folderAssets';
import {
  ClipboardRecord,
  ClipboardStatus,
  ClipboardStore,
} from '../nodeServer/store/clipboard';
import {
  startClipboardListener,
  stopClipboardListener,
  restartClipboardListener,
  isClipboardListenerAlive,
  NativeClipboardData,
  getClipboardImage,
  getClipboardText,
} from '../native/clipboard';

export interface ClipboardItem {
  id: string;
  type: 'text' | 'image' | 'file';
  content: string;
  timestamp: number;
  description?: string;
  attachmentPath?: string;
  status?: ClipboardStatus;
  metaJson?: string;
}

type StoredClipboardItem = Omit<ClipboardItem, 'content'> & {
  content?: string;
};

type ClipboardHistoryStoreData = {
  history: StoredClipboardItem[];
};

const ClipboardHistoryStoreKey = 'history';
const ClipboardHistoryMaxAge = 7 * 24 * 60 * 60 * 1000;
const ClipboardImageFileExtension = '.png';

const isClipboardItemType = (
  type: unknown,
): type is ClipboardItem['type'] => {
  return type === 'text' || type === 'image' || type === 'file';
};

const isStoredClipboardItem = (
  value: unknown,
): value is StoredClipboardItem => {
  if (!value || typeof value !== 'object') {
    return false;
  }

  const item = value as Partial<StoredClipboardItem>;

  return (
    typeof item.id === 'string' &&
    isClipboardItemType(item.type) &&
    typeof item.timestamp === 'number' &&
    (typeof item.content === 'string' || typeof item.content === 'undefined') &&
    (typeof item.description === 'string' || typeof item.description === 'undefined') &&
    (typeof item.attachmentPath === 'string' || typeof item.attachmentPath === 'undefined')
  );
};

export class ClipboardManager {
  private static instance: ClipboardManager;

  private readonly store = new Store<ClipboardHistoryStoreData>({
    name: 'clipboard-history',
    defaults: {
      history: [],
    },
  });

  private readonly imageDirectory = CLIPBOARD_IMAGE_PATH;

  private history: ClipboardItem[] = [];

  private initPromise: Promise<void>;

  private listenerHealthTimer: NodeJS.Timeout | null = null;

  private constructor() {
    fs.mkdirSync(this.imageDirectory, { recursive: true });
    this.initPromise = this.initHistory();
    this.start();
    this.startListenerHealthCheck();
  }

  public static getInstance(): ClipboardManager {
    if (!ClipboardManager.instance) {
      ClipboardManager.instance = new ClipboardManager();
    }

    return ClipboardManager.instance;
  }

  public start() {
    startClipboardListener((data: NativeClipboardData) => {
      void this.handleClipboardUpdate(data);
    });
  }

  private startListenerHealthCheck() {
    if (this.listenerHealthTimer) {
      return;
    }

    this.listenerHealthTimer = setInterval(() => {
      if (!isClipboardListenerAlive()) {
        restartClipboardListener();
      }
    }, 5000);
  }

  public stop() {
    if (this.listenerHealthTimer) {
      clearInterval(this.listenerHealthTimer);
      this.listenerHealthTimer = null;
    }
    stopClipboardListener();
  }

  private async initHistory() {
    await this.migrateStoreHistory();
    await this.refreshHistory();
    await ClipboardStore.clearExpiredRecords();
    await ClipboardStore.pruneOrphanAttachments(this.imageDirectory);
  }

  private loadStoreHistory(): ClipboardItem[] {
    const storedHistory = this.store.get(ClipboardHistoryStoreKey, []);

    if (!Array.isArray(storedHistory)) {
      return [];
    }

    const cutoff = Date.now() - ClipboardHistoryMaxAge;
    return storedHistory
      .filter(isStoredClipboardItem)
      .filter((item) => item.timestamp >= cutoff)
      .map((item) => this.hydrateStoredItem(item))
      .filter((item): item is ClipboardItem => item !== null)
      .sort((left, right) => right.timestamp - left.timestamp);
  }

  private hydrateStoredItem(item: StoredClipboardItem): ClipboardItem | null {
    if (item.type !== 'image') {
      if (!item.content || item.content.trim().length === 0) {
        return null;
      }

      return {
        id: item.id,
        type: item.type,
        content: item.content,
        timestamp: item.timestamp,
        description: item.description,
      };
    }

    if (item.content && item.content.startsWith('data:image/')) {
      return {
        id: item.id,
        type: item.type,
        content: item.content,
        timestamp: item.timestamp,
        description: item.description,
        attachmentPath: item.attachmentPath,
      };
    }

    if (item.attachmentPath && fs.existsSync(item.attachmentPath)) {
      const imageBuffer = fs.readFileSync(item.attachmentPath);

      if (imageBuffer.length > 0) {
        return {
          id: item.id,
          type: item.type,
          content: `data:image/png;base64,${imageBuffer.toString('base64')}`,
          timestamp: item.timestamp,
          description: item.description,
          attachmentPath: item.attachmentPath,
        };
      }
    }

    return null;
  }

  private async migrateStoreHistory() {
    const storeHistory = this.loadStoreHistory();

    if (!storeHistory.length) {
      return;
    }

    const records = await ClipboardStore.queryAll();
    const recordIds = new Set(records.map((item) => item.id));

    for (let index = storeHistory.length - 1; index >= 0; index -= 1) {
      const item = storeHistory[index];
      if (!recordIds.has(item.id)) {
        await this.saveItem(item);
      }
    }

    this.store.set(ClipboardHistoryStoreKey, []);
  }

  private recordToItem(item: ClipboardRecord): ClipboardItem {
    return {
      id: item.id,
      type: item.type,
      content: item.content,
      timestamp: item.timestamp,
      description: item.description,
      attachmentPath: item.attachmentPath,
      status: item.status,
      metaJson: item.metaJson,
    };
  }

  private async refreshHistory() {
    const records = await ClipboardStore.queryActive();
    this.history = records.map((item) => this.recordToItem(item));
  }

  private getImageAttachmentPath(id: string): string {
    return path.join(this.imageDirectory, `${id}${ClipboardImageFileExtension}`);
  }

  private async handleClipboardUpdate(data: NativeClipboardData) {
    if (data.shouldIgnore) {
      return;
    }

    const timestamp = Date.now();
    const id = `${timestamp}-${randomUUID()}`;

    if (data.isFile && data.files && data.files.length > 0) {
      const item: ClipboardItem = {
        id,
        type: 'file',
        content: JSON.stringify(data.files),
        timestamp,
        description: `Copied ${data.files.length} files`,
      };
      void this.addToHistory(item);
      return;
    }

    if (data.isText) {
      const text = data.text || getClipboardText() || (await clipboard.readText());
      if (text && text.trim().length > 0) {
        const item: ClipboardItem = {
          id,
          type: 'text',
          content: text,
          timestamp,
          description: text.length > 50 ? `${text.substring(0, 50)}...` : text,
        };
        void this.addToHistory(item);
      }
      return;
    }

    if (data.isImage) {
      const buffer = getClipboardImage();
      if (buffer && buffer.length > 0) {
        const item: ClipboardItem = {
          id,
          type: 'image',
          content: `data:image/png;base64,${buffer.toString('base64')}`,
          timestamp,
          description: 'Image',
        };
        void this.addToHistory(item);
        return;
      }

      const imageBuffer = await readClipboardImageBuffer();
      if (imageBuffer?.length) {
        const image = nativeImage.createFromBuffer(imageBuffer);
        if (!image.isEmpty()) {
          const item: ClipboardItem = {
            id,
            type: 'image',
            content: `data:image/png;base64,${imageBuffer.toString('base64')}`,
            timestamp,
            description: `Image ${image.getSize().width}x${image.getSize().height}`,
          };
          void this.addToHistory(item);
        }
      }
    }
  }

  private async addToHistory(item: ClipboardItem) {
    await this.initPromise;

    if (this.history.length > 0) {
      const top = this.history[0];
      if (top.type === item.type && top.content === item.content) {
        return;
      }
    }

    await this.saveItem(item);
    await ClipboardStore.clearExpiredRecords();
    await this.refreshHistory();
  }

  private async saveItem(item: ClipboardItem) {
    const attachmentPath =
      item.type === 'image'
        ? await this.prepareImageAttachment(item)
        : undefined;

    await ClipboardStore.save(item, attachmentPath, item.metaJson);
  }

  private async prepareImageAttachment(item: ClipboardItem): Promise<string> {
    const attachmentPath = this.getImageAttachmentPath(item.id);

    if (
      item.attachmentPath &&
      item.attachmentPath !== attachmentPath &&
      fs.existsSync(item.attachmentPath) &&
      !item.content.startsWith('data:image/')
    ) {
      fs.copyFileSync(item.attachmentPath, attachmentPath);
    }

    return attachmentPath;
  }

  public async getHistory(): Promise<ClipboardItem[]> {
    await this.initPromise;
    await this.refreshHistory();

    return this.history.map((item) => ({
      ...item,
    }));
  }
}
