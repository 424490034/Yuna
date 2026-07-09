import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { app } from 'electron';
import {
  emitAIToolExecEnd,
  emitAIToolExecLog,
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

export type PandocRunResult = {
  stdout: string;
  stderr: string;
  exitCode: number | null;
};

export async function runPandoc(
  toolName: string,
  args: string[],
): Promise<PandocRunResult> {
  return await new Promise<PandocRunResult>((resolve, reject) => {
    const child = spawn('pandoc', args, {
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (buf: Buffer) => {
      const text = buf.toString();
      stdout += text;
      logToolExec(toolName, 'stdout', text);
    });
    child.stderr.on('data', (buf: Buffer) => {
      const text = buf.toString();
      stderr += text;
      logToolExec(toolName, 'stderr', text);
    });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => resolve({ stdout, stderr, exitCode: code }));
  });
}

export function isSpawnNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const maybe = error as { code?: unknown };
  return maybe.code === 'ENOENT';
}

export function guessExtensionByToFormat(to: string): string {
  const normalized = to.trim().toLowerCase();
  if (!normalized) return 'out';
  if (normalized === 'markdown' || normalized === 'gfm') return 'md';
  if (normalized === 'plain') return 'txt';
  if (normalized === 'html5') return 'html';
  return normalized;
}
