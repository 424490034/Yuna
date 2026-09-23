/**
 * yunaImageAttachmentCore 测试 — yuna 独立附件原语（目录/relPath/越界守卫/拷贝/读取）。
 *
 * 覆盖：relPath 生成与名字消毒、绝对路径解析越界守卫、拷贝落盘、
 * dataUrl 读取（mime 推断/sha256 stale/缺失文件诚实空）、契约自注册路由。
 */

import './helpers/messagePortPolyfill';

// info electron app.getPath 由测试持有可变 userData（适配器注册闭包延迟读取）
let mockUserData = '';
jest.mock('electron', () => ({
  app: { getPath: jest.fn(() => mockUserData) },
}));

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
	buildYunaAttachmentRelPath,
	sanitizeYunaAttachmentName,
	resolveYunaAttachmentAbsPath,
	YUNA_IDE_ATTACHMENT_PREFIX,
	copyIntoYunaAttachmentDir,
	copyIntoYunaAttachments,
	readYunaAttachmentDataUrlFrom,
	writeYunaAttachmentBuffer,
	copyYunaDroppedFile,
} from '../yunaImageAttachmentCore';
import { resolveImageAttachmentDataUrl } from '../../../../aiRuntime/core/imageAttachmentContract';

/** 1x1 PNG（最小合法图片字节；读取 mime 推断用） */
const TINY_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
	'base64',
);

let dir = '';

beforeAll(async () => {
	dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-attach-'));
	mockUserData = dir;
});

afterAll(async () => {
	await fs.rm(dir, { recursive: true, force: true });
});

describe('relPath 生成与名字消毒', () => {
	it('buildYunaAttachmentRelPath：前缀 + 时间戳/uuid/安全名', () => {
		const rel = buildYunaAttachmentRelPath('shot.png', 123, 'abc123');
		expect(rel.startsWith(YUNA_IDE_ATTACHMENT_PREFIX)).toBe(true);
		expect(rel).toBe(`${YUNA_IDE_ATTACHMENT_PREFIX}123-abc123-shot.png`);
	});

	it('sanitizeYunaAttachmentName：非法字符替换为下划线，保留中文名', () => {
		expect(sanitizeYunaAttachmentName('a/b:c.png')).toBe('a_b_c.png');
		expect(sanitizeYunaAttachmentName('截图 文件<v1>.png')).toBe('截图_文件_v1_.png');
	});
});

describe('resolveYunaAttachmentAbsPath 越界守卫', () => {
	it('合法 relPath 解析为目录内 basename', () => {
		const rel = `${YUNA_IDE_ATTACHMENT_PREFIX}1-abc-x.png`;
		expect(resolveYunaAttachmentAbsPath(dir, rel)).toBe(path.join(dir, '1-abc-x.png'));
	});

	it('错误前缀 / 子目录穿越 / 上级引用 → null', () => {
		expect(resolveYunaAttachmentAbsPath(dir, '.other/x.png')).toBeNull();
		expect(resolveYunaAttachmentAbsPath(dir, `${YUNA_IDE_ATTACHMENT_PREFIX}sub/x.png`)).toBeNull();
		expect(resolveYunaAttachmentAbsPath(dir, `${YUNA_IDE_ATTACHMENT_PREFIX}../x.png`)).toBeNull();
	});
});

describe('copyIntoYunaAttachmentDir 拷贝落盘', () => {
	it('拷贝源文件并返回可解析的 relPath（存在性校验）', async () => {
		const src = path.join(dir, 'src-shot.png');
		await fs.writeFile(src, TINY_PNG);
		const rel = await copyIntoYunaAttachmentDir(dir, src);
		expect(rel).not.toBeNull();
		const abs = resolveYunaAttachmentAbsPath(dir, rel as string);
		expect(abs).not.toBeNull();
		await expect(fs.readFile(abs as string)).resolves.toEqual(TINY_PNG);
	});

	it('源文件不存在 → null', async () => {
		const rel = await copyIntoYunaAttachmentDir(dir, path.join(dir, 'ghost.png'));
		expect(rel).toBeNull();
	});
});

describe('readYunaAttachmentDataUrlFrom 读取', () => {
	it('读取为 png dataUrl；sha256 不符时 stale=true', async () => {
		const src = path.join(dir, 'read-shot.png');
		await fs.writeFile(src, TINY_PNG);
		const rel = await copyIntoYunaAttachmentDir(dir, src);
		const ok = await readYunaAttachmentDataUrlFrom(dir, rel as string, undefined);
		expect(ok.dataUrl).toMatch(/^data:image\/png;base64,/);
		const stale = await readYunaAttachmentDataUrlFrom(dir, rel as string, 'deadbeef');
		expect(stale.stale).toBe(true);
		expect(stale.dataUrl).toMatch(/^data:image\/png;base64,/);
	});

	it('文件缺失 → dataUrl null（诚实空）', async () => {
		const r = await readYunaAttachmentDataUrlFrom(dir, `${YUNA_IDE_ATTACHMENT_PREFIX}ghost.png`);
		expect(r.dataUrl).toBeNull();
	});
});

describe('契约自注册路由', () => {
	it('yuna 前缀经契约路由命中本适配器（公共入口 → app 派生目录）', async () => {
		const src = path.join(dir, 'route-shot.png');
		await fs.writeFile(src, TINY_PNG);
		const rel = await copyIntoYunaAttachments(src);
		const r = await resolveImageAttachmentDataUrl(rel as string);
		expect(r?.dataUrl).toMatch(/^data:image\/png;base64,/);
	});
});

describe('buffer 写入与拖拽拷贝原语', () => {
	it('writeYunaAttachmentBuffer：base64 buffer 落盘且 relPath 可解析回读', async () => {
		const rel = await writeYunaAttachmentBuffer(dir, TINY_PNG, '粘贴 截图.png');
		expect(rel.startsWith(YUNA_IDE_ATTACHMENT_PREFIX)).toBe(true);
		const abs = resolveYunaAttachmentAbsPath(dir, rel);
		expect(abs).not.toBeNull();
		await expect(fs.readFile(abs as string)).resolves.toEqual(TINY_PNG);
	});

	it('copyYunaDroppedFile：拖拽文件拷贝进附件目录', async () => {
		const src = path.join(dir, 'drop-me.png');
		await fs.writeFile(src, TINY_PNG);
		const rel = await copyYunaDroppedFile(dir, src);
		const abs = resolveYunaAttachmentAbsPath(dir, rel);
		await expect(fs.readFile(abs as string)).resolves.toEqual(TINY_PNG);
	});
});
