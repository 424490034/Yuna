/** 组合器附件身份登记：把主进程签发的 ID 持久映射到受控附件文件。 */

import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { resolveYunaAttachmentAbsPath } from './yunaImageAttachmentCore';

/** 附件来源固定值，供渲染层区分真实上传与普通工作区引用。 */
export const YUNA_UPLOADED_ATTACHMENT_SOURCE = 'uploaded-attachment' as const;

/** 主进程签发给组合器的附件身份。 */
export type YunaAttachmentIdentity = {
	attachmentId: string;
	source: typeof YUNA_UPLOADED_ATTACHMENT_SOURCE;
	name: string;
};

/** 持久登记的单个附件记录。 */
type RegistryEntry = {
	attachmentId: string;
	relPath: string;
	name: string;
	createdAt: string;
};

/** 持久登记文件结构。 */
type RegistryFile = {
	version: 1;
	entries: RegistryEntry[];
};

/** 可解析的附件 ID 形状。 */
const ATTACHMENT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

/** 附件目录内的私有登记文件名。 */
const REGISTRY_FILE_NAME = '.composer-attachments.json';

/** 串行化登记读写，避免并发签发覆盖同一份索引。 */
let registryQueue: Promise<void> = Promise.resolve();

/** 以当前异步链为互斥边界执行登记操作。 */
function withRegistryLock<T>(task: () => Promise<T>): Promise<T> {
	const run = registryQueue.then(task, task);
	registryQueue = run.then(
		() => undefined,
		() => undefined,
	);
	return run;
}

/** 规范化允许交付给插件显示的文件名。 */
function normalizeAttachmentName(value: string, relPath: string): string {
	const leaf = value.replace(/\\/g, '/').split('/').pop() ?? '';
  // eslint-disable-next-line no-control-regex
	const cleaned = leaf.replace(/[\u0000-\u001f\u007f]+/gu, '').trim().slice(0, 255);
	return cleaned || path.basename(relPath);
}

/** 校验登记值并返回单个合法记录。 */
function parseRegistryEntry(value: unknown): RegistryEntry | null {
	if (!value || typeof value !== 'object') {
		return null;
	}
	const item = value as Record<string, unknown>;
	if (
		typeof item.attachmentId !== 'string' ||
		!ATTACHMENT_ID_RE.test(item.attachmentId) ||
		typeof item.relPath !== 'string' ||
		typeof item.name !== 'string' ||
		item.name.length === 0 ||
		typeof item.createdAt !== 'string'
	) {
		return null;
	}
	return {
		attachmentId: item.attachmentId.toLowerCase(),
		relPath: item.relPath,
		name: normalizeAttachmentName(item.name, item.relPath),
		createdAt: item.createdAt,
	};
}

/** 读取登记文件；不存在视为空登记，损坏时显式失败。 */
async function readRegistry(dir: string): Promise<Map<string, RegistryEntry>> {
	const registryPath = path.join(dir, REGISTRY_FILE_NAME);
	let raw: string;
	try {
		raw = await fs.readFile(registryPath, 'utf8');
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
			return new Map();
		}
		throw error;
	}
	const parsed = JSON.parse(raw) as Partial<RegistryFile> | null;
	if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.entries)) {
		throw new Error('attachment-registry-corrupt');
	}
	const entries = new Map<string, RegistryEntry>();
	for (const value of parsed.entries) {
		const entry = parseRegistryEntry(value);
		if (!entry || entries.has(entry.attachmentId)) {
			throw new Error('attachment-registry-corrupt');
		}
		if (!resolveYunaAttachmentAbsPath(dir, entry.relPath)) {
			throw new Error('attachment-registry-corrupt');
		}
		entries.set(entry.attachmentId, entry);
	}
	return entries;
}

/** 原子写回附件登记，临时文件仅位于同一受控目录。 */
async function writeRegistry(dir: string, entries: Map<string, RegistryEntry>): Promise<void> {
	const registryPath = path.join(dir, REGISTRY_FILE_NAME);
	const tempPath = path.join(dir, `.${REGISTRY_FILE_NAME}.${randomUUID()}.tmp`);
	const payload: RegistryFile = { version: 1, entries: [...entries.values()] };
	await fs.writeFile(tempPath, JSON.stringify(payload), 'utf8');
	try {
		await fs.rename(tempPath, registryPath);
	} catch (error) {
		await fs.rm(tempPath, { force: true }).catch(() => undefined);
		throw error;
	}
}

/** 确认目标为附件目录内真实普通文件，拒绝目录与符号链接。 */
async function assertStoredAttachment(dir: string, relPath: string): Promise<string> {
	const absPath = resolveYunaAttachmentAbsPath(dir, relPath);
	if (!absPath) {
		throw new Error('attachment-path-invalid');
	}
	const [rootReal, targetStat, targetReal] = await Promise.all([
		fs.realpath(dir),
		fs.lstat(absPath),
		fs.realpath(absPath),
	]);
	if (!targetStat.isFile() || targetStat.isSymbolicLink()) {
		throw new Error('attachment-not-file');
	}
	const relative = path.relative(rootReal, targetReal);
	if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
		throw new Error('attachment-path-outside-root');
	}
	return targetReal;
}

/** 为已落盘附件签发持久身份；原文件名仅做显示用途。 */
export async function issueYunaAttachmentIdentity(
	dir: string,
	relPath: string,
	originalName: string,
): Promise<YunaAttachmentIdentity> {
	await fs.mkdir(dir, { recursive: true });
	await assertStoredAttachment(dir, relPath);
	const entry: RegistryEntry = {
		attachmentId: randomUUID().toLowerCase(),
		relPath,
		name: normalizeAttachmentName(originalName, relPath),
		createdAt: new Date().toISOString(),
	};
	await withRegistryLock(async () => {
		const entries = await readRegistry(dir);
		entries.set(entry.attachmentId, entry);
		await writeRegistry(dir, entries);
	});
	return {
		attachmentId: entry.attachmentId,
		source: YUNA_UPLOADED_ATTACHMENT_SOURCE,
		name: entry.name,
	};
}

/** 按签发 ID 解析并读取附件原始字节，重启后仍可验证同一登记。 */
export async function readYunaAttachmentByIdentity(
	dir: string,
	attachmentId: string,
): Promise<{ bytes: Buffer; name: string; relPath: string } | null> {
	const normalizedId = attachmentId.trim().toLowerCase();
	if (!ATTACHMENT_ID_RE.test(normalizedId)) {
		return null;
	}
	const entry = await withRegistryLock(async () => (await readRegistry(dir)).get(normalizedId));
	if (!entry) {
		return null;
	}
	try {
		const targetReal = await assertStoredAttachment(dir, entry.relPath);
		return {
			bytes: await fs.readFile(targetReal),
			name: entry.name,
			relPath: entry.relPath,
		};
	} catch {
		return null;
	}
}
