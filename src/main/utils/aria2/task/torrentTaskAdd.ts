import path from 'node:path';
import type { TorrentFileEntry } from '../utils/torrent';
import {
  acquireBtInfoHashAdmission,
  inspectBtDuplicate,
  TorrentDuplicateConflictError,
  type BtDuplicatePolicy,
} from './btDuplicatePolicy';
import { parseSelectFileOption } from './btInfoHash';
import {
  assertNoBtStorageOperationOverlap,
  findBtOutputConflict,
} from './btOutputConflict';
import {
  attachBtOutputGid,
  releaseBtOutputReservation,
  reserveBtOutput,
  withBtOutputAdmission,
} from './btOutputReservation';
import {
  emitBtDuplicateConflict,
  loadBtDuplicateCandidates,
} from './magnetMetadataRuntime';
import { buildBtIndexOut, pickAvailableOutputName } from './outputNaming';
import { outputPathIdentity } from './outputPathIdentity';

/** 种子添加引擎接口 */
export interface TorrentAddEngine {
  /** 添加种子任务 */
  addTorrent(params: {
    torrent: string;
    uris?: string[];
    options?: Record<string, unknown>;
  }): Promise<string>;
}

/** 已解析种子添加输入 */
export interface AddParsedTorrentInput {
  /** 种子 base64 */
  torrentBase64: string;
  /** 种子 info hash */
  infoHash: string;
  /** 任务名称 */
  name: string;
  /** 是否多文件任务 */
  multiFile: boolean;
  /** 文件列表 */
  files: TorrentFileEntry[];
  /** 请求选择的文件序号 */
  selectedFiles: number[];
  /** 保存目录 */
  saveDir: string;
  /** 去重策略 */
  duplicatePolicy: BtDuplicatePolicy;
  /** 引擎选项 */
  options?: Record<string, unknown>;
  /** 额外 URI */
  uris?: string[];
}

/**
 * 解析请求选择的文件序号
 * @param files 种子文件列表
 * @param options 引擎选项
 * @returns 文件序号列表
 */
export const resolveTorrentSelectedFiles = (
  files: readonly TorrentFileEntry[],
  options: Record<string, unknown> | undefined,
): number[] => {
  const raw = options?.['select-file'];
  const parsed = parseSelectFileOption(
    typeof raw === 'string' ? raw : undefined,
  );
  const available = new Set(files.map((file) => file.index));
  const selected =
    parsed.length > 0 ? parsed.filter((index) => available.has(index)) : [];
  return selected.length > 0
    ? selected
    : files.map((file) => file.index);
};

/** 种子输出命名方案 */
interface BtOutputPlan {
  /** 最终保存目录 */
  targetDir: string;
  /** 唯一根名称（单文件=文件名，多文件=根目录名） */
  uniqueRoot: string;
  /** index-out 条目（无冲突时为空） */
  indexOut: string[];
}

/**
 * 解析最终输出命名：同名时按 Chrome 风格自动加 (N)，避免直接报错
 * @param saveDir 基础目录
 * @param name 任务名称
 * @param multiFile 是否多文件任务
 * @param files 种子文件列表
 * @returns 输出命名方案
 */
const resolveOutputPlan = async (
  saveDir: string,
  name: string,
  multiFile: boolean,
  files: readonly TorrentFileEntry[],
): Promise<BtOutputPlan> => {
  const conflict = await findBtOutputConflict(saveDir, name, multiFile);
  if (!conflict) {
    return { targetDir: saveDir, uniqueRoot: name, indexOut: [] };
  }
  const uniqueRoot = await pickAvailableOutputName(
    name,
    async (candidate) =>
      (await findBtOutputConflict(saveDir, candidate, multiFile)) !== null,
    multiFile ? 'folder' : 'file',
  );
  return {
    targetDir: saveDir,
    uniqueRoot,
    indexOut: buildBtIndexOut(uniqueRoot, files, multiFile, name),
  };
};

/**
 * 将引擎错误转换为可读的种子冲突
 * @param error 原始错误
 * @param input 添加输入
 * @returns 可读错误
 */
const toTorrentAddError = (
  error: unknown,
  input: AddParsedTorrentInput,
): Error => {
  if (error instanceof TorrentDuplicateConflictError) {
    return error;
  }
  const message = (error as Error).message || '未知错误';
  if (/duplicate|already|info hash|infohash/i.test(message)) {
    const conflict = {
      reason: 'active-info-hash' as const,
      infoHash: input.infoHash,
      targetDir: outputPathIdentity(input.saveDir),
      existingTaskId: null,
      existingTaskName: null,
      existingTaskStatus: null,
      canCreateCopy: false,
    };
    emitBtDuplicateConflict(conflict);
    return new TorrentDuplicateConflictError(conflict);
  }
  return new Error(`种子任务添加失败：${message}`);
};

/**
 * 添加已解析种子任务
 * 在 info hash 与目录双准入下完成去重、输出预留和引擎添加
 * @param engine 引擎客户端
 * @param input 添加输入
 * @returns 新任务 GID
 */
export const addParsedBtTask = async (
  engine: TorrentAddEngine,
  input: AddParsedTorrentInput,
): Promise<string> => {
  const releaseAdmission = await acquireBtInfoHashAdmission(input.infoHash);
  try {
    const candidates = await loadBtDuplicateCandidates(input.infoHash);
    const admission = inspectBtDuplicate(candidates, {
      infoHash: input.infoHash,
      saveDir: input.saveDir,
      selectedFiles: input.selectedFiles,
      duplicatePolicy: input.duplicatePolicy,
    });
    if (admission.action === 'conflict') {
      emitBtDuplicateConflict(admission.conflict);
      throw new TorrentDuplicateConflictError(admission.conflict);
    }
    if (admission.action === 'reuse') {
      return admission.gid;
    }
    return withBtOutputAdmission([input.saveDir], async () => {
      await assertNoBtStorageOperationOverlap([input.saveDir]);
      // 在目录准入内重新解析，避免并发添加看到过期的冲突结果
      const plan = await resolveOutputPlan(
        input.saveDir,
        input.name,
        input.multiFile,
        input.files,
      );
      await assertNoBtStorageOperationOverlap([plan.targetDir]);
      const finalPath = path.join(plan.targetDir, plan.uniqueRoot);
      const reservationId = reserveBtOutput({
        gid: `pending:${input.infoHash}`,
        finalPath,
        infoHash: input.infoHash,
        multiFile: input.multiFile,
      });
      try {
        const options: Record<string, unknown> = {
          ...(input.options ?? {}),
          dir: plan.targetDir,
        };
        // info 冲突时用 index-out 重命名种子根，单文件改名、多文件换根目录
        delete options.out;
        delete options['index-out'];
        delete options.indexOut;
        if (plan.indexOut.length > 0) {
          options['index-out'] = plan.indexOut;
        }
        if (input.selectedFiles.length > 0) {
          options['select-file'] = input.selectedFiles.join(',');
        }
        const gid = await engine.addTorrent({
          torrent: input.torrentBase64,
          uris: input.uris,
          options,
        });
        attachBtOutputGid(reservationId, gid);
        return gid;
      } catch (error) {
        releaseBtOutputReservation(reservationId);
        throw toTorrentAddError(error, input);
      }
    });
  } finally {
    releaseAdmission();
  }
};
