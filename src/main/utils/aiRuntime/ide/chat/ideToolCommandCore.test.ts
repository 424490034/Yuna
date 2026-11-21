/**
 * 工具命令核心单测：挂载判定、帮助渲染与 argv 解析。
 */
import {
	ToolCommandUsageError,
	isMountableAsToolCommand,
	isToolCommandName,
	normalizeToolCommandSchema,
	parseToolCommandArgs,
	renderToolCommandHelp,
} from './ideToolCommandCore';

/** 典型工具 schema（必填位置参数 + 枚举 + 布尔 + 数组） */
const SAMPLE_SCHEMA = {
	type: 'object',
	properties: {
		action: { type: 'string', enum: ['navigate', 'reload'], description: '动作' },
		file: { type: 'string', description: '目标文件' },
		timeout: { type: 'integer', description: '超时秒数' },
		dry_run: { type: 'boolean', description: '仅预览' },
		tag: { type: 'array', items: { type: 'string' }, description: '标签' },
	},
	required: ['action'],
} as const;

describe('工具命令挂载判定', () => {
	it('合法命令词：接受下划线/点/连字符，拒绝保留字与非法起点', () => {
		expect(isToolCommandName('lsp')).toBe(true);
		expect(isToolCommandName('ast_grep')).toBe(true);
		expect(isToolCommandName('browser.capture')).toBe(true);
		expect(isToolCommandName('wait')).toBe(false);
		expect(isToolCommandName('bash')).toBe(false);
		expect(isToolCommandName('1tool')).toBe(false);
		expect(isToolCommandName('a b')).toBe(false);
	});

	it('仅 discoverable 且非顶层豁免/传输工具可挂载', () => {
		expect(isMountableAsToolCommand({ name: 'lsp', loadMode: 'discoverable' })).toBe(true);
		expect(isMountableAsToolCommand({ name: 'lsp', loadMode: 'essential' })).toBe(false);
		expect(isMountableAsToolCommand({ name: 'todo', loadMode: 'discoverable' })).toBe(false);
		expect(isMountableAsToolCommand({ name: 'bash', loadMode: 'discoverable' })).toBe(false);
		expect(isMountableAsToolCommand({ name: 'wait', loadMode: 'discoverable' })).toBe(false);
	});
});

describe('工具命令帮助渲染', () => {
	it('由 schema 生成用法、位置参数、选项与保留字段说明', () => {
		const help = renderToolCommandHelp({ name: 'browser', description: '浏览器操作', schema: SAMPLE_SCHEMA });
		expect(help).toContain('browser — 浏览器操作');
		expect(help).toContain('Usage:');
		expect(help).toContain('<action>');
		expect(help).toContain('--action {navigate|reload}');
		expect(help).toContain('--timeout <INTEGER>');
		expect(help).toContain('--no-dry-run');
		expect(help).toContain('--tag <STRING>...');
		expect(help).toContain('-j, --json <JSON>');
		expect(help).toContain('@FILE');
		expect(help).toContain('-h, --help');
	});
});

describe('工具命令 argv 解析', () => {
	it('位置参数 + flag + 布尔取反 + 整数强制', async () => {
		const args = await parseToolCommandArgs(
			SAMPLE_SCHEMA,
			['navigate', '--file', 'a.ts', '--timeout', '12', '--no-dry-run'],
			{ cwd: 'D:/r', stdin: '' },
		);
		expect(args).toEqual({ action: 'navigate', file: 'a.ts', timeout: 12, dry_run: false });
	});

	it('数组 flag 可重复并聚合', async () => {
		const args = await parseToolCommandArgs(SAMPLE_SCHEMA, ['reload', '--tag', 'a', '--tag', 'b'], {
			cwd: 'D:/r',
			stdin: '',
		});
		expect(args.tag).toEqual(['a', 'b']);
	});

	it('--json 合并原始对象（flag 覆盖位置参数）', async () => {
		const args = await parseToolCommandArgs(
			SAMPLE_SCHEMA,
			['-j', '{"action":"reload","timeout":5}', '--timeout', '9'],
			{ cwd: 'D:/r', stdin: '' },
		);
		expect(args).toEqual({ action: 'reload', timeout: 9 });
	});

	it('@FILE 读取对象并合并；相对路径基于 cwd', async () => {
		const seen: string[] = [];
		const args = await parseToolCommandArgs(SAMPLE_SCHEMA, ['--json', '@/tmp/args.json'], {
			cwd: 'D:/repo',
			stdin: '',
			readSource: async (absolutePath) => {
				seen.push(absolutePath);
				return '{"action":"reload","file":"b.ts"}';
			},
		});
		expect(args).toEqual({ action: 'reload', file: 'b.ts' });
		expect(seen[0]?.endsWith('args.json')).toBe(true);
	});

	it('裸 - 读取 stdin 并绑定到剩余位置参数', async () => {
		const args = await parseToolCommandArgs(SAMPLE_SCHEMA, ['--file', '-', 'reload'], {
			cwd: 'D:/r',
			stdin: 'from-stdin\n',
		});
		expect(args.file).toBe('from-stdin');
	});

	it('-- 终止选项解析，其后文本按位置参数绑定', async () => {
		const args = await parseToolCommandArgs(SAMPLE_SCHEMA, ['--file', 'a.ts', '--', 'reload'], {
			cwd: 'D:/r',
			stdin: '',
		});
		expect(args.action).toBe('reload');
	});

	it('枚举越界与缺失必填均抛用法错误', async () => {
		await expect(parseToolCommandArgs(SAMPLE_SCHEMA, ['unknown'], { cwd: 'D:/r', stdin: '' })).rejects.toThrow(
			ToolCommandUsageError,
		);
		await expect(parseToolCommandArgs(SAMPLE_SCHEMA, [], { cwd: 'D:/r', stdin: '' })).rejects.toThrow(
			/missing required argument/,
		);
	});

	it('未知 flag 抛用法错误', async () => {
		await expect(
			parseToolCommandArgs(SAMPLE_SCHEMA, ['reload', '--missing', 'x'], { cwd: 'D:/r', stdin: '' }),
		).rejects.toThrow(/unknown flag/);
	});
});

describe('工具命令 schema 归一', () => {
	it('解析本地 $ref 并保留属性描述', () => {
		const normalized = normalizeToolCommandSchema({
			type: 'object',
			properties: { target: { $ref: '#/$defs/target' } },
			required: ['target'],
			$defs: { target: { type: 'string', description: '目标' } },
		});
		const properties = normalized.properties as Record<string, Record<string, unknown>>;
		expect(properties.target?.type).toBe('string');
		expect(properties.target?.description).toBe('目标');
	});
});
