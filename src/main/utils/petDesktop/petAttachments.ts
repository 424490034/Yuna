/**
 * petAttachments — 桌宠图片附件落盘库（userData/pet-attachments）。
 *
 * 记忆只保存 attachmentId 引用（sha256 前 16 位 + 归一化扩展名），本体落在本地目录；
 * 同 sha256 复用既有文件（幂等），写入走临时文件 + rename 保证原子性。
 * 本模块同时向图片附件契约注册读取适配器，供对话派发时把 pet 附件内联进模型请求。
 */
import { app } from 'electron';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { registerImageAttachmentAdapter } from '../aiRuntime/core/imageAttachmentContract';
import { preprocessImageForSend } from '../aiRuntime/ide/chat/imagePreprocessCore';
import type { ImageAttachmentResolveOptions } from '../aiRuntime/core/imageAttachmentContract';

/** 附件目录名（userData 下） */
const PET_ATTACHMENT_DIR_NAME = 'pet-attachments';

/** 附件虚拟路径前缀（与 relPath 约定一致；图片契约按此前缀路由） */
export const PET_ATTACHMENT_RELPATH_PREFIX = 'pet-attachments/';

/** 单文件体积上限（10MB） */
export const PET_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

/** 允许的图片扩展名（归一化后，不含点） */
const ALLOWED_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);

/** 附件 id 形状（防目录穿越：仅 16 位小写十六进制 + 扩展名） */
const ATTACHMENT_ID_PATTERN = /^[a-z0-9]{16}\.[a-z0-9]+$/;

/**
 * sourcePath 白名单目录（惰性解析；nodeServer 对外 HTTP 通道只接受这些目录内的源文件）。
 *
 * 对外 API 的 save 走 base64 通道是主路径；sourcePath 仅服务本机拾取场景，
 * 限定系统临时目录与用户图片/下载目录，防止把任意本机文件复制进附件库。
 */
const SOURCE_PATH_ROOTS: ReadonlyArray<() => string> = [
  () => app.getPath('temp'),
  () => app.getPath('downloads'),
  () => app.getPath('pictures'),
];

/** 校验源路径是否在白名单目录内（防任意路径读取） */
export const isSourcePathAllowed = (sourcePath: string): boolean => {
  /** 归一化绝对路径 */
  const resolved = path.resolve(sourcePath.trim());
  return SOURCE_PATH_ROOTS.some((getRoot) => {
    /** 白名单根目录 */
    const root = path.resolve(getRoot());
    const rel = path.relative(root, resolved);
    // info 不越出根目录（rel 非空且不以 .. 开头）才放行
    return rel.length > 0 && !rel.startsWith('..') && !path.isAbsolute(rel);
  });
};

/** 保存成功结果 */
export interface PetAttachmentSaved {
  /** 是否成功 */
  ok: true;
  /** 附件 id（sha256 前 16 位 + 扩展名） */
  attachmentId: string;
  /** 虚拟相对路径（pet-attachments/<id>） */
  relPath: string;
  /** 字节数 */
  size: number;
  /** 完整 sha256 */
  sha256: string;
}

/** 保存失败结果 */
export interface PetAttachmentFailure {
  /** 是否成功 */
  ok: false;
  /** 失败原因 */
  error: 'invalid-extension' | 'too-large' | 'source-unavailable' | 'invalid-data' | 'write-failed';
}

/** 保存入参：源文件路径 或 内存数据 + 扩展名 */
export type PetAttachmentSaveInput =
  | { sourcePath: string }
  | { data: Uint8Array; ext: string };

/** 获取附件存储目录（userData/pet-attachments） */
export const getPetAttachmentDir = (): string =>
  path.join(app.getPath('userData'), PET_ATTACHMENT_DIR_NAME);

/** 归一化扩展名（去点、小写；非法返回空串） */
const normalizeExtension = (raw: string): string => {
  const ext = raw.trim().replace(/^\.+/, '').toLowerCase();
  return ALLOWED_EXTENSIONS.has(ext) ? ext : '';
};

/** 按源文件路径推断可用扩展名（白名单外返回空串） */
const extensionFromPath = (sourcePath: string): string =>
  normalizeExtension(path.extname(sourcePath));

/** 读取源文件字节（失败或非普通文件返回 null） */
const readSourceFile = async (sourcePath: string): Promise<Uint8Array | null> => {
  try {
    /** 源文件元信息 */
    const stat = await fs.stat(sourcePath);
    if (!stat.isFile()) {
      return null;
    }
    return new Uint8Array(await fs.readFile(sourcePath));
  } catch {
    return null;
  }
};

/** 临时文件名（同目录，保证 rename 不跨设备） */
const buildTempName = (attachmentId: string): string =>
  `.${attachmentId}.${randomUUID().slice(0, 8)}.tmp`;

/** 原子写入：临时文件 + rename；目标已存在时丢弃临时文件（幂等复用） */
const writeAtomically = async (dir: string, attachmentId: string, data: Uint8Array): Promise<boolean> => {
  /** 目标绝对路径 */
  const target = path.join(dir, attachmentId);
  // info 同 sha256 已落盘则直接复用，不重复写
  const existed = await fs
    .stat(target)
    .then((stat) => stat.isFile())
    .catch(() => false);
  if (existed) {
    return true;
  }
  /** 临时文件路径 */
  const temp = path.join(dir, buildTempName(attachmentId));
  try {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(temp, data);
    await fs.rename(temp, target);
    return true;
  } catch {
    await fs.rm(temp, { force: true }).catch(() => undefined);
    return false;
  }
};

/** 保存附件（sourcePath 或 data+ext；幂等复用同 sha256） */
export const savePetAttachment = async (
  input: PetAttachmentSaveInput,
): Promise<PetAttachmentSaved | PetAttachmentFailure> => {
  /** 待落盘字节 */
  let data: Uint8Array;
  /** 归一化扩展名 */
  let ext: string;
  if ('sourcePath' in input) {
    const sourcePath = input.sourcePath.trim();
    // info 对外通道只接受白名单目录内的源文件（temp/downloads/pictures），防任意路径读取
    if (!sourcePath || !isSourcePathAllowed(sourcePath)) {
      return { ok: false, error: 'invalid-extension' };
    }
    ext = extensionFromPath(sourcePath);
    if (!ext) {
      return { ok: false, error: 'invalid-extension' };
    }
    const read = await readSourceFile(sourcePath);
    if (!read) {
      return { ok: false, error: 'source-unavailable' };
    }
    data = read;
  } else {
    ext = normalizeExtension(input.ext);
    if (!ext) {
      return { ok: false, error: 'invalid-extension' };
    }
    data = input.data;
  }
  if (!(data instanceof Uint8Array) || data.byteLength === 0) {
    return { ok: false, error: 'invalid-data' };
  }
  if (data.byteLength > PET_ATTACHMENT_MAX_BYTES) {
    return { ok: false, error: 'too-large' };
  }
  /** 完整 sha256 与附件 id */
  const sha256 = createHash('sha256').update(data).digest('hex');
  const attachmentId = `${sha256.slice(0, 16)}.${ext}`;
  /** 目录与原子写入 */
  const dir = getPetAttachmentDir();
  const written = await writeAtomically(dir, attachmentId, data);
  if (!written) {
    return { ok: false, error: 'write-failed' };
  }
  return {
    ok: true,
    attachmentId,
    relPath: `${PET_ATTACHMENT_DIR_NAME}/${attachmentId}`,
    size: data.byteLength,
    sha256,
  };
};

/** 解析附件 id 为绝对路径（形状不符/文件不存在返回 null） */
export const resolvePetAttachment = async (attachmentId: string): Promise<string | null> => {
  if (typeof attachmentId !== 'string' || !ATTACHMENT_ID_PATTERN.test(attachmentId)) {
    return null;
  }
  /** 存储目录内绝对路径 */
  const dir = path.resolve(getPetAttachmentDir());
  const absPath = path.join(dir, attachmentId);
  // info 路径形状校验后再确认归属，双保险防穿越
  if (path.dirname(absPath) !== dir) {
    return null;
  }
  const exists = await fs
    .stat(absPath)
    .then((stat) => stat.isFile())
    .catch(() => false);
  return exists ? absPath : null;
};

/** 删除附件（不存在或 id 非法返回 false） */
export const deletePetAttachment = async (attachmentId: string): Promise<boolean> => {
  const absPath = await resolvePetAttachment(attachmentId);
  if (!absPath) {
    return false;
  }
  try {
    await fs.rm(absPath, { force: true });
    return true;
  } catch {
    return false;
  }
};

/** 扩展名到 MIME（未知按二进制流） */
const extensionToMime = (ext: string): string =>
  ext === 'jpg'
    ? 'image/jpeg'
    : ['png', 'webp', 'gif'].includes(ext)
      ? `image/${ext}`
      : 'application/octet-stream';

/**
 * 读取桌宠附件为内联 dataURL（供图片契约路由）。
 *
 * 只接受本目录形状内的 attachmentId；发送前按 provider 预算压缩，
 * 压缩失败回退原图尽力交付，读取失败返回 null 由调用方落占位文案。
 */
export const readPetAttachmentDataUrl = async (
  relPath: string,
  expectedSha256?: string,
  options?: ImageAttachmentResolveOptions,
): Promise<{ dataUrl: string | null; stale: boolean }> => {
  if (!relPath.startsWith(PET_ATTACHMENT_RELPATH_PREFIX)) {
    return { dataUrl: null, stale: false };
  }
  /** 相对路径内的附件 id */
  const attachmentId = relPath.slice(PET_ATTACHMENT_RELPATH_PREFIX.length);
  try {
    /** 附件绝对路径（形状校验 + 存在性校验） */
    const absPath = await resolvePetAttachment(attachmentId);
    if (!absPath) {
      return { dataUrl: null, stale: false };
    }
    /** 原始字节 */
    const raw = await fs.readFile(absPath);
    // info stale 判定：调用方缓存的 sha256 与磁盘当前内容不符时提示模型按当前版本理解
    const diskSha256 = createHash('sha256').update(raw).digest('hex');
    const stale = Boolean(expectedSha256) && expectedSha256 !== diskSha256;
    /** 原图 MIME */
    const mime = extensionToMime(path.extname(absPath).slice(1).toLowerCase());
    // info 发送前压缩：超限大图不直发 base64；失败回退原图尽力交付
    let outBuf: Buffer = raw;
    let outMime = mime;
    const pre = await preprocessImageForSend(raw, {
      ...(options?.providerIdentity ? { providerIdentity: options.providerIdentity } : {}),
    });
    if (pre.ok) {
      outBuf = pre.buffer;
      outMime = pre.mimeType;
    }
    return { dataUrl: `data:${outMime};base64,${outBuf.toString('base64')}`, stale };
  } catch {
    return { dataUrl: null, stale: false };
  }
};

// info 模块组装期自注册：桌宠附件前缀路由到本适配器（对话派发时内联进模型请求）
registerImageAttachmentAdapter({
  prefix: PET_ATTACHMENT_RELPATH_PREFIX,
  resolveDataUrl: readPetAttachmentDataUrl,
});
