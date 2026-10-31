/**
 * @jest-environment node
 */
// info errno 归类：MCP 资源未命中归 ENOENT（此前误归 EIO），单元分类 + 会话端到端双锁定
import { createUrlShellFixture, type UrlShellFixture } from './helpers/urlShellFixture';
import { classifyUrlShellError, toUrlShellFsError } from '../urlShellRouteCore';
import { expectUrlFsCode } from './helpers/urlShellAssert';

/** 生产 mcp handler 未命中同形消息 */
const MCP_MISS_MESSAGE =
	'No MCP server has resource "mcp://demo/file".\n\nAvailable resources:\n- mcp://demo/a';

describe('命令通道 URL 文件系统：MCP 未命中 errno 对齐', () => {
	it('分类：No MCP server has resource 归 ENOENT', () => {
		expect(classifyUrlShellError(new Error(MCP_MISS_MESSAGE))).toBe('ENOENT');
	});

	it('包装：toUrlShellFsError 透传 ENOENT 码', () => {
		const error = toUrlShellFsError(new Error(MCP_MISS_MESSAGE));
		expect(error.code).toBe('ENOENT');
		expect(error.message).toContain('No MCP server has resource');
	});

	describe('会话端到端（真实 handler 未命中）', () => {
		let fixture: UrlShellFixture;

		beforeEach(async () => {
			fixture = await createUrlShellFixture();
		});

		afterEach(async () => {
			await fixture.dispose();
		});

		it('readPrefix 命中未命中消息时 errno 为 ENOENT', async () => {
			const session = fixture.makeSession();
			await expectUrlFsCode(session.readPrefix('mpm://thing', 16), 'ENOENT');
			await session.dispose();
		});

		it('prepareCommand 改写期未命中 errno 为 ENOENT', async () => {
			const session = fixture.makeSession();
			await expectUrlFsCode(session.prepareCommand('cat mpm://thing'), 'ENOENT');
			await session.dispose();
		});
	});
});
