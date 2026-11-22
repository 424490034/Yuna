/**
 * 宿主 shell URL 改写单测：普通词、附着选项、重定向、glob 与 heredoc 边界。
 */
import { hostCommandUrls, type UrlBacking } from '../hostUrlsCore';

/** 固定映射的 URL 基建 */
function makeBacking(map: Record<string, string>): UrlBacking {
	return async (url) => map[url];
}

describe('宿主 shell URL 改写', () => {
	it('普通词与带引号词改写为宿主路径', async () => {
		const backing = makeBacking({ 'local://a.txt': '/tmp/a.txt' });
		await expect(hostCommandUrls('cat local://a.txt', backing)).resolves.toBe('cat /tmp/a.txt');
		await expect(hostCommandUrls('cat "local://a.txt"', backing)).resolves.toBe('cat /tmp/a.txt');
	});

	it('附着在选项、短选项与 @ 上的 URL 保留前缀', async () => {
		const backing = makeBacking({
			'local://docs/a.md': '/tmp/docs/a.md',
			'local://out.bin': '/tmp/out.bin',
			'local://body.json': '/tmp/body.json',
		});
		await expect(hostCommandUrls('cat --include=local://docs/a.md', backing)).resolves.toBe(
			'cat --include=/tmp/docs/a.md',
		);
		await expect(hostCommandUrls('tool -olocal://out.bin', backing)).resolves.toBe('tool -o/tmp/out.bin');
		await expect(hostCommandUrls('curl @local://body.json', backing)).resolves.toBe('curl @/tmp/body.json');
	});

	it('按宿主 shell 语法族选择引号（PowerShell 单引号防变量展开）', async () => {
		const backing = makeBacking({ 'local://a.txt': 'C:\\tmp\\$dir\\a.txt' });
		await expect(hostCommandUrls('Get-Content local://a.txt', backing, 'pwsh.exe')).resolves.toBe(
			"Get-Content 'C:\\tmp\\$dir\\a.txt'",
		);
	});

	it('重定向目标改写且保留操作符', async () => {
		const backing = makeBacking({ 'local://out.txt': '/tmp/out.txt' });
		await expect(hostCommandUrls('echo hi > local://out.txt', backing)).resolves.toBe(
			'echo hi > /tmp/out.txt',
		);
		await expect(hostCommandUrls('cat < local://out.txt', backing)).resolves.toBe('cat < /tmp/out.txt');
	});

	it('未加引号的 glob 末段继续交给 shell 展开', async () => {
		const backing = makeBacking({ 'local://logs/*.txt': '/tmp/logs/*.txt' });
		await expect(hostCommandUrls('cat local://logs/*.txt', backing)).resolves.toBe(
			'cat /tmp/logs/*.txt',
		);
	});

	it('heredoc 正文保持原样', async () => {
		const backing = makeBacking({ 'local://a.txt': '/tmp/a.txt' });
		const command = "cat <<'EOF'\nlocal://a.txt\nEOF";
		await expect(hostCommandUrls(command, backing)).resolves.toBe(command);
	});

	it('未映射 scheme、无路径 URL 与自行解析 URL 的命令保持原样', async () => {
		const backing = makeBacking({ 'local://a.txt': '/tmp/a.txt' });
		await expect(hostCommandUrls('cat nosuch://x', backing)).resolves.toBe('cat nosuch://x');
		await expect(hostCommandUrls('cat local://', backing)).resolves.toBe('cat local://');
		await expect(hostCommandUrls('yuna read local://a.txt', backing)).resolves.toBe(
			'yuna read local://a.txt',
		);
	});

	it('含空白的 URL 仅当宿主文件存在时才改写', async () => {
		const backing = makeBacking({ 'local://a b': '/tmp/missing-file-a-b' });
		await expect(hostCommandUrls('cat local://a b', backing)).resolves.toBe('cat local://a b');
	});
});
