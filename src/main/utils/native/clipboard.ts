import { getNative } from '../desktopWindow';
import { debugLogger } from '../logger';

export interface NativeClipboardData {
  isFile: boolean;
  isText: boolean;
  isImage: boolean;
  shouldIgnore?: boolean;
  text?: string;
  files?: string[];
}

type NativeClipboardCallback = (data: NativeClipboardData) => void;

type NativeClipboardExports = {
  startClipboardListener?: (callback: NativeClipboardCallback) => void;
  stopClipboardListener?: () => void;
  isClipboardListenerAlive?: () => boolean;
  readClipboardSnapshot?: () => NativeClipboardData;
  getClipboardText?: () => string;
  getClipboardFiles?: () => string[];
  getClipboardImage?: () => Buffer;
  writeClipboardText?: (text: string) => boolean;
  writeClipboardFiles?: (files: string[]) => boolean;
  writeClipboardImage?: (buffer: Buffer) => boolean;
};

let isListening = false;
let listenerCallback: NativeClipboardCallback | null = null;

export function startClipboardListener(callback: NativeClipboardCallback) {
  const web = getNative() as NativeClipboardExports;
  try {
    if (web.startClipboardListener && !isListening) {
      listenerCallback = callback;
      web.startClipboardListener(callback);
      isListening = true;
    }
  } catch (e) {
    debugLogger.error('Failed to start clipboard listener:', e);
  }
}

export function restartClipboardListener() {
  const web = getNative() as NativeClipboardExports;
  try {
    if (!listenerCallback || !web.startClipboardListener) {
      return;
    }

    if (web.stopClipboardListener && isListening) {
      web.stopClipboardListener();
    }

    web.startClipboardListener(listenerCallback);
    isListening = true;
  } catch (e) {
    debugLogger.error('Failed to restart clipboard listener:', e);
    isListening = false;
  }
}

export function stopClipboardListener() {
  const web = getNative() as NativeClipboardExports;
  try {
    if (web.stopClipboardListener && isListening) {
      web.stopClipboardListener();
      isListening = false;
    }
  } catch (e) {
    debugLogger.error('Failed to stop clipboard listener:', e);
  }
}

export function isClipboardListenerAlive(): boolean {
  const web = getNative() as NativeClipboardExports;
  try {
    return web.isClipboardListenerAlive?.() ?? false;
  } catch (e) {
    debugLogger.error('Failed to check clipboard listener:', e);
    return false;
  }
}

export function readClipboardSnapshot(): NativeClipboardData | null {
  const web = getNative() as NativeClipboardExports;
  try {
    return web.readClipboardSnapshot?.() ?? null;
  } catch (e) {
    debugLogger.error('Failed to read clipboard snapshot:', e);
    return null;
  }
}

export function getClipboardText(): string {
  const web = getNative() as NativeClipboardExports;
  try {
    return web.getClipboardText?.() ?? '';
  } catch (e) {
    debugLogger.error('Failed to get clipboard text:', e);
    return '';
  }
}

export function getClipboardFiles(): string[] {
  const web = getNative() as NativeClipboardExports;
  try {
    return web.getClipboardFiles?.() ?? [];
  } catch (e) {
    debugLogger.error('Failed to get clipboard files:', e);
    return [];
  }
}

export function getClipboardImage(): Buffer | null {
  const web = getNative() as NativeClipboardExports;
  try {
    return web.getClipboardImage?.() ?? null;
  } catch (e) {
    debugLogger.error('Failed to get clipboard image:', e);
    return null;
  }
}

export function writeClipboardText(text: string): boolean {
  const web = getNative() as NativeClipboardExports;
  try {
    return web.writeClipboardText?.(text) ?? false;
  } catch (e) {
    debugLogger.error('Failed to write clipboard text:', e);
    return false;
  }
}

export function writeClipboardFiles(files: string[]): boolean {
  const web = getNative() as NativeClipboardExports;
  try {
    return web.writeClipboardFiles?.(files) ?? false;
  } catch (e) {
    debugLogger.error('Failed to write clipboard files:', e);
    return false;
  }
}

export function writeClipboardImage(buffer: Buffer): boolean {
  const web = getNative() as NativeClipboardExports;
  try {
    return web.writeClipboardImage?.(buffer) ?? false;
  } catch (e) {
    debugLogger.error('Failed to write clipboard image:', e);
    return false;
  }
}
