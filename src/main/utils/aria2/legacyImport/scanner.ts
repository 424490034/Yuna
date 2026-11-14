import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { parseTorrentMetadata } from '../utils/torrent';
import { outputPathIdentity } from '../task/outputPathIdentity';
import {
  digestBytes,
  isPathWithin,
  readLegacyFile,
  safeLegacyComponent,
  safeLegacyDirectory,
  safeLegacyOutput,
} from './profile';
import {
  createAssumedCapabilities,
  decideBtActivation,
  decideHttpActivation,
} from './activation';
import { authorizeLegacyPath } from './authorization';
import {
  parseLegacySession,
  parseSelectFile,
  recognizableType,
  resolveTorrentReference,
} from './sessionParser';
import { readTorrentTrackers } from './torrent';
import type {
  LegacyCandidate,
  LegacyEngineCapabilities,
  LegacyImportItem,
  LegacyItemType,
  LegacyLedgerRecord,
  LegacyReason,
  LegacySessionEntry,
  LegacySnapshot,
  LegacySnapshotFile,
  LegacySource,
} from './types';

/** 扫描依赖 */
export interface LegacyScanDeps {
  /** 进程存活判断 */
  isProcessRunning: (pid: number) => boolean;
  /** 引擎能力 */
  capabilities?: LegacyEngineCapabilities;
  /** 已知导入账本（按条目键） */
  ledger?: Map<string, LegacyLedgerRecord>;
  /** 已被占用的输出路径 */
  claimedPaths?: string[];
}

/** 已选文件解析结果 */
interface SelectionResult {
  /** 文件序号（1 起） */
  files: number[];
  /** 选择是否已知 */
  known: boolean;
}

/**
 * 解析 JSON 对象
 * @param value 文本
 * @returns 对象
 */
const parseObject = (value: string): Record<string, unknown> => {
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('legacyImport.invalidSource');
  }
  return parsed as Record<string, unknown>;
};

/**
 * 判断路径是否已存在
 * @param value 路径
 * @returns 是否存在
 */
const pathExists = (value: string): boolean => {
  try {
    return existsSync(value);
  } catch {
    return false;
  }
};

/**
 * 判断目录内是否存在 aria2 控制文件
 * @param root 目录
 * @returns 是否存在控制文件
 */
const hasControlFile = (root: string): boolean => {
  try {
    const entries = readdirSync(root, { withFileTypes: true });
    return entries.some(
      (entry) => entry.isFile() && entry.name.endsWith('.aria2'),
    );
  } catch {
    return false;
  }
};

/**
 * 判断 BT 输出是否可作为检查点继续
 * @param outputPath 输出路径
 * @param multiFile 是否多文件任务
 * @returns 是否存在检查点
 */
const btHasCheckpoint = (outputPath: string, multiFile: boolean): boolean => {
  if (pathExists(`${outputPath}.aria2`)) {
    return true;
  }
  return multiFile && pathExists(outputPath)
    ? hasControlFile(outputPath)
    : false;
};

/**
 * 校验路径是否位于授权目录内
 * @param candidate 待校验路径
 * @param root 授权根目录
 * @returns 是否通过授权
 */
const isAuthorizedPath = async (
  candidate: string,
  root: string,
): Promise<boolean> => {
  try {
    await authorizeLegacyPath({
      candidate,
      roots: [root],
      allowMissing: true,
    });
    return true;
  } catch {
    return false;
  }
};

/**
 * 计算输出路径冲突身份
 * @param value 路径
 * @returns 比较身份
 */
const pathIdentity = (value: string): string => {
  try {
    return outputPathIdentity(value);
  } catch {
    return path.resolve(value);
  }
};

/**
 * 判断输出路径是否与既有路径重叠
 * @param outputPath 输出路径
 * @param claimed 既有路径
 * @returns 是否重叠
 */
const overlapsClaimed = (outputPath: string, claimed: string[]): boolean => {
  const identity = pathIdentity(outputPath);
  return claimed.some((other) => {
    const candidate = pathIdentity(other);
    return (
      identity === candidate ||
      identity.startsWith(`${candidate}${path.sep}`) ||
      candidate.startsWith(`${identity}${path.sep}`)
    );
  });
};

/**
 * 解析 HTTP 文件名
 * @param entry 会话条目
 * @returns 文件名
 */
const httpName = (entry: LegacySessionEntry): string => {
  if (entry.options.out) {
    return entry.options.out;
  }
  const first = entry.uris[0] ?? '';
  try {
    const pathname = new URL(first).pathname;
    const last = decodeURIComponent(pathname.split('/').at(-1) ?? '');
    return last || 'download';
  } catch {
    throw new Error('legacyImport.invalidSource');
  }
};

/**
 * 解析磁力显示名称
 * @param entry 会话条目
 * @returns 显示名称
 */
const magnetName = (entry: LegacySessionEntry): string => {
  if (entry.options.out) {
    return entry.options.out;
  }
  try {
    return (
      new URL(entry.uris[0] ?? '').searchParams.get('dn') ?? 'Magnet'
    );
  } catch {
    return 'Magnet';
  }
};

/**
 * 构建条目基础信息
 * @param entry 会话条目
 * @param system 系统配置
 * @returns 基础条目
 */
const buildItem = (
  entry: LegacySessionEntry,
  system: Record<string, unknown>,
): LegacyImportItem => {
  const type = recognizableType(entry.uris[0]);
  const dir = entry.options.dir ?? String(system.dir ?? '');
  return {
    itemId: entry.itemKey,
    name: entry.options.out || '—',
    saveDir: safeLegacyDirectory(dir),
    type,
    selectable: true,
    reason: 'fresh-download-required',
    outputPath: null,
    requestOptions: entry.requestOptions.length
      ? entry.requestOptions
      : undefined,
    ignoredOptions: entry.ignoredOptions.length
      ? entry.ignoredOptions
      : undefined,
    legacyGid: entry.gid,
    trackers: entry.trackers.length ? entry.trackers : undefined,
  };
};

/**
 * 标记条目不可选
 * @param item 条目
 * @param reason 原因
 */
const rejectItem = (item: LegacyImportItem, reason: LegacyReason): void => {
  item.selectable = false;
  item.reason = reason;
};

/**
 * 构建内容稳定键
 * @param type 类型
 * @param outputPath 输出路径
 * @param entry 会话条目
 * @returns 稳定键
 */
const buildContentKey = (
  type: LegacyItemType,
  outputPath: string,
  entry: LegacySessionEntry,
): string => {
  const content = entry.trackers.length
    ? [...entry.trackers].sort()
    : [...entry.uris].sort();
  return `entry:${digestBytes(JSON.stringify([type, outputPath, content]))}`;
};

/**
 * 扫描单个旧版来源
 * @param source 来源
 * @param deps 扫描依赖
 * @returns 扫描快照
 */
export const scanLegacySource = async (
  source: LegacySource,
  deps: LegacyScanDeps,
): Promise<LegacySnapshot> => {
  const files: LegacySnapshotFile[] = [];
  const required = async (name: string): Promise<LegacySnapshotFile> => {
    const file = await readLegacyFile(source, name);
    if (!file) {
      throw new Error('legacyImport.invalidSource');
    }
    files.push(file);
    return file;
  };
  const user = parseObject((await required('user.json')).bytes.toString('utf8'));
  const system = parseObject(
    (await required('system.json')).bytes.toString('utf8'),
  );
  if (
    typeof system.dir !== 'string' ||
    !('theme' in user || 'locale' in user || 'auto-resume-all' in user)
  ) {
    throw new Error('legacyImport.invalidSource');
  }
  const session = await required('download.session');
  const pidFile = await readLegacyFile(source, 'engine.pid', true);
  if (pidFile) {
    files.push(pidFile);
  }
  const pid = pidFile ? Number(pidFile.bytes.toString('utf8').trim()) : null;
  const running =
    pid !== null &&
    Number.isSafeInteger(pid) &&
    pid > 0 &&
    deps.isProcessRunning(pid);
  const capabilities = deps.capabilities ?? createAssumedCapabilities();
  const claimed = [...(deps.claimedPaths ?? [])];
  const candidates: LegacyCandidate[] = [];
  for (const entry of parseLegacySession(session.bytes)) {
    const item = buildItem(entry, system);
    const candidate: LegacyCandidate = {
      item,
      entry,
      outputPath: null,
      torrent: null,
      torrentRelativePath: null,
      torrentBytes: null,
      selectedFiles: [],
      selectionKnown: false,
      trackers: [],
    };
    candidates.push(candidate);
    try {
      await (async (): Promise<void> => {
        if (entry.reason && entry.reason !== 'request-settings-required') {
          rejectItem(item, entry.reason);
          return;
        }
        const first = entry.uris[0];
        if (!first) {
          throw new Error('legacyImport.invalidSource');
        }
        const dir = entry.options.dir ?? String(system.dir);
        if (first.startsWith('magnet:?')) {
          item.type = 'magnet';
          item.name = magnetName(entry);
          candidate.outputPath = safeLegacyOutput(dir, item.name);
          rejectItem(item, 'metadata-required');
          return;
        }
        if (/^https?:\/\//i.test(first)) {
          const valid = entry.uris.every((uri) => {
            try {
              const url = new URL(uri);
              return (
                (url.protocol === 'http:' || url.protocol === 'https:') &&
                !url.username &&
                !url.password
              );
            } catch {
              return false;
            }
          });
          if (!valid) {
            throw new Error('legacyImport.invalidSource');
          }
          item.type = 'http';
          item.name = httpName(entry);
          candidate.outputPath = safeLegacyOutput(dir, item.name);
          if (!candidate.outputPath) {
            rejectItem(item, 'unsafe-path');
            return;
          }
          if (
            !(await isAuthorizedPath(candidate.outputPath, dir)) ||
            !(await isAuthorizedPath(`${candidate.outputPath}.aria2`, dir))
          ) {
            rejectItem(item, 'unsafe-path');
            return;
          }
          if (item.requestOptions?.length && entry.uris.length > 1) {
            rejectItem(item, 'mirrors-unsupported');
            return;
          }
          const control = `${candidate.outputPath}.aria2`;
          const controlExists = pathExists(control);
          if (pathExists(candidate.outputPath) && !controlExists) {
            rejectItem(item, 'path-conflict');
            return;
          }
          const decision = await decideHttpActivation({
            outputPath: candidate.outputPath,
            capabilities,
          });
          if (decision.outcome === 'unavailable') {
            rejectItem(item, decision.reason);
            return;
          }
          item.reason =
            item.requestOptions?.length && !controlExists
              ? 'request-settings-required'
              : decision.reason;
          return;
        }
        const reference = resolveTorrentReference(source.root, first);
        let relative = path.relative(source.root, reference);
        if (
          entry.uris.length !== 1 ||
          !relative.endsWith('.torrent') ||
          !isPathWithin(source.root, reference) ||
          !relative ||
          relative.startsWith('..')
        ) {
          item.type = 'bt';
          item.name = entry.options.out || path.basename(reference);
          rejectItem(item, 'metadata-required');
          return;
        }
        relative = relative.split(path.sep).join('/');
        const torrentFile = await readLegacyFile(source, relative);
        if (!torrentFile) {
          rejectItem(item, 'metadata-required');
          return;
        }
        if (
          !files.some(
            (file) => file.relativePath === torrentFile.relativePath,
          )
        ) {
          files.push(torrentFile);
        }
        const torrent = parseTorrentMetadata(
          torrentFile.bytes.toString('base64'),
        );
        if (
          !torrent.files.length ||
          torrent.files.length > 10000 ||
          !safeLegacyComponent(torrent.name) ||
          !Number.isSafeInteger(torrent.totalLength)
        ) {
          throw new Error('legacyImport.invalidSource');
        }
        let selection: SelectionResult;
        try {
          selection = entry.options['select-file']
            ? parseSelectFile(
                entry.options['select-file'],
                torrent.files.length,
              )
            : {
                files:
                  torrent.files.length === 1 ? [torrent.files[0].index] : [],
                known: torrent.files.length === 1,
              };
        } catch {
          rejectItem(item, 'invalid-record');
          return;
        }
        const trackers = readTorrentTrackers(torrentFile.bytes);
        candidate.item.type = 'bt';
        candidate.item.name = entry.options.out || torrent.name;
        candidate.torrent = torrent;
        candidate.torrentRelativePath = relative;
        candidate.torrentBytes = torrentFile.bytes;
        candidate.selectedFiles = selection.files;
        candidate.selectionKnown = selection.known;
        candidate.trackers = [...new Set([...trackers, ...entry.trackers])];
        candidate.trackers.forEach((tracker) => {
          if (item.trackers && !item.trackers.includes(tracker)) {
            item.trackers.push(tracker);
          } else if (!item.trackers) {
            item.trackers = [tracker];
          }
        });
        item.selectedFiles = selection.files;
        item.selectionKnown = selection.known;
        candidate.outputPath = safeLegacyOutput(dir, torrent.name);
        if (!candidate.outputPath) {
          rejectItem(item, 'unsafe-path');
          return;
        }
        if (
          !(await isAuthorizedPath(candidate.outputPath, dir)) ||
          !(await isAuthorizedPath(`${candidate.outputPath}.aria2`, dir))
        ) {
          rejectItem(item, 'unsafe-path');
          return;
        }
        if (pathExists(candidate.outputPath) && torrent.multiFile) {
          for (const file of torrent.files) {
            const member = path.join(candidate.outputPath, file.path);
            if (!(await isAuthorizedPath(member, dir))) {
              rejectItem(item, 'unsafe-path');
              return;
            }
          }
        }
        if (pathExists(candidate.outputPath)) {
          if (!btHasCheckpoint(candidate.outputPath, torrent.multiFile)) {
            rejectItem(item, 'path-conflict');
            return;
          }
          const decision = await decideBtActivation({
            outputPath: candidate.outputPath,
            multiFile: torrent.multiFile,
            capabilities,
          });
          if (decision.outcome === 'unavailable') {
            rejectItem(item, decision.reason);
            return;
          }
          item.reason = 'verification-required';
        } else {
          item.reason = selection.known
            ? 'verification-required'
            : 'selection-required';
        }
        if (!selection.known) {
          item.reason = 'selection-required';
        }
      })();
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === 'legacyImport.tooLarge'
      ) {
        throw error;
      }
      rejectItem(item, 'invalid-record');
    }
    if (!candidate.outputPath && item.selectable) {
      rejectItem(item, 'unsafe-path');
    }
    if (!entry.gid && candidate.outputPath) {
      entry.itemKey = buildContentKey(
        item.type,
        candidate.outputPath,
        entry,
      );
      item.itemId = entry.itemKey;
    }
    const ledger = deps.ledger?.get(entry.itemKey);
    if (ledger) {
      rejectItem(
        item,
        ledger.state === 'deleted'
          ? 'deleted-import'
          : ledger.entryDigest !== entry.digest
            ? 'changed-source'
            : 'already-imported',
      );
      continue;
    }
    if (
      item.selectable &&
      candidate.outputPath &&
      item.type !== 'magnet' &&
      overlapsClaimed(candidate.outputPath, claimed)
    ) {
      rejectItem(item, 'path-conflict');
      continue;
    }
    if (item.selectable && candidate.outputPath && item.type !== 'magnet') {
      claimed.push(candidate.outputPath);
    }
  }
  const sourceId = digestBytes(`${source.root}\0${source.identity}`);
  const digest = digestBytes(
    files
      .map(
        (file) =>
          `${file.relativePath}\0${file.digest}\0${file.identity ?? ''}`,
      )
      .sort()
      .join('\n'),
  );
  return { source, sourceId, digest, files, candidates, running };
};
