import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import path from 'path';
import { app } from 'electron';
import * as fs from 'fs/promises';
import {
  emitAIToolExecEnd,
  emitAIToolExecLog,
  emitAIToolExecProgress,
  emitAIToolExecStart,
} from '../../utils/interaction';

export function getDownloadsDirPath(): string {
  try {
    if (app && typeof app.getPath === 'function') {
      return app.getPath('downloads');
    }
  } catch (e) {
    void e;
  }

  return path.join(homedir(), 'Downloads');
}

export async function ensureDirForFile(filePath: string): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
}

export function resolveOutputPath(params: {
  outputPath?: string;
  extension: string;
  fileNameBase?: string;
}): string {
  const { outputPath, extension, fileNameBase } = params;

  if (outputPath && outputPath.trim()) {
    return outputPath.trim();
  }

  const base = (fileNameBase && fileNameBase.trim()) || randomUUID();
  const normalizedExt = extension.startsWith('.') ? extension : `.${extension}`;
  return path.join(getDownloadsDirPath(), `${base}${normalizedExt}`);
}

type FluentFfmpegProgress = {
  frames: number;
  currentFps: number;
  currentKbps: number;
  targetSize: number;
  timemark: string;
  percent?: number;
};

interface EventEmitterLike {
  on(event: 'start', listener: (command: string) => void): this;
  on(event: 'stderr', listener: (line: string) => void): this;
  on(
    event: 'progress',
    listener: (progress: FluentFfmpegProgress) => void,
  ): this;
}

function pickNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

function pickString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

export function startToolExec(toolName: string, title?: string): void {
  emitAIToolExecStart(toolName, title);
}

export function endToolExec(
  toolName: string,
  status: 'success' | 'error' | 'cancelled',
  message?: string,
): void {
  emitAIToolExecEnd(toolName, status, message);
}

export function logToolExec(
  toolName: string,
  level: 'stdout' | 'stderr' | 'info' | 'warn' | 'error',
  message: string,
): void {
  const trimmed = message.trim();
  if (!trimmed) return;
  emitAIToolExecLog(toolName, level, trimmed);
}

export function progressToolExec(
  toolName: string,
  progress: {
    percent?: number;
    timemark?: string;
    fps?: number;
    kbps?: number;
    targetSizeKb?: number;
    stage?: string;
  },
): void {
  emitAIToolExecProgress(toolName, progress);
}

export function bindFluentFfmpegEvents(
  toolName: string,
  command: EventEmitterLike,
): void {
  let lastProgressAt = 0;
  let lastLogAt = 0;

  command.on('start', (cmdLine: string) => {
    const text = pickString(cmdLine);
    if (text) {
      logToolExec(toolName, 'info', text);
    }
  });

  command.on('stderr', (line: string) => {
    const text = pickString(line);
    if (!text) {
      return;
    }
    const now = Date.now();
    if (now - lastLogAt < 120) {
      return;
    }
    lastLogAt = now;
    logToolExec(toolName, 'stderr', text);
  });

  command.on('progress', (progress: FluentFfmpegProgress) => {
    const now = Date.now();
    if (now - lastProgressAt < 200) {
      return;
    }
    lastProgressAt = now;

    const percent = pickNumber(progress.percent);
    const timemark = pickString(progress.timemark);
    const fps = pickNumber(progress.currentFps);
    const kbps = pickNumber(progress.currentKbps);
    const targetSizeKb = pickNumber(progress.targetSize);

    progressToolExec(toolName, {
      percent,
      timemark,
      fps,
      kbps,
      targetSizeKb,
    });
  });
}
