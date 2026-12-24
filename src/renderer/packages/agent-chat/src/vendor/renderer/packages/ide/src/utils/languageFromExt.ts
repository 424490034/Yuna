/**
 * 文件路径到 Monaco language id 的唯一权威映射。
 * language id 取自 monaco-editor 0.53.0 内置注册名（basic-languages 与内置语言服务），
 * 编辑器内所有需要推断语言的场景统一走本模块，避免多处副本对同一文件得出不同 language id。
 */

/** 未识别语言时的兜底 id（Monaco 内置纯文本模式） */
export const PLAINTEXT_LANGUAGE = 'plaintext';

/**
 * 扩展名（小写、不含点）到 language id 的映射。
 * 同一扩展名被多个内置语言声明时在此表内固定取舍，避免依赖注册顺序；每行三组仅为压缩行数。
 */
const EXT_TO_LANGUAGE: Readonly<Record<string, string>> = {
	abap: 'abap', aes: 'sophia', ascx: 'xml',
	asp: 'html', aspx: 'html', azcli: 'azcli',
	bash: 'shell', bat: 'bat', bicep: 'bicep',
	c: 'c', cake: 'csharp', cc: 'cpp',
	clj: 'clojure', cljc: 'clojure', cljs: 'clojure',
	cls: 'apex', cmd: 'bat', coffee: 'coffeescript',
	config: 'xml', cpp: 'cpp', cs: 'csharp',
	csp: 'csp', cshtml: 'razor', csproj: 'xml',
	csx: 'csharp', css: 'css', cts: 'typescript',
	ctp: 'php', cyp: 'cypher', cypher: 'cypher',
	cxx: 'cpp', dart: 'dart', dats: 'postiats',
	dax: 'msdax', dockerfile: 'dockerfile', dtd: 'xml',
	ecl: 'ecl', edn: 'clojure', env: 'ini',
	es6: 'javascript', ex: 'elixir', exs: 'elixir',
	flow: 'flow9', fs: 'fsharp', fsi: 'fsharp',
	fsscript: 'fsharp', fsx: 'fsharp', ftl: 'freemarker2',
	ftlh: 'freemarker2', ftlx: 'freemarker2', gemspec: 'ruby',
	gitconfig: 'ini', go: 'go', gql: 'graphql',
	graphql: 'graphql', gyp: 'python', gypi: 'python',
	h: 'c', handlebars: 'handlebars', har: 'json',
	hats: 'postiats', hbs: 'handlebars', hcl: 'hcl',
	hh: 'cpp', hpp: 'cpp', htm: 'html',
	html: 'html', hxx: 'cpp', i3: 'm3',
	iecplc: 'st', iecst: 'st', ig: 'm3',
	ini: 'ini', ipynb: 'json', jade: 'pug',
	jav: 'java', java: 'java', jl: 'julia',
	js: 'javascript', jshtm: 'html', json: 'json',
	jsonc: 'json', jsp: 'html', jsx: 'javascript',
	kt: 'kotlin', kts: 'kotlin', lc3lib: 'st',
	less: 'less', lex: 'lexon', ligo: 'pascaligo',
	liquid: 'liquid', lua: 'lua', m: 'objective-c',
	m3: 'm3', markdown: 'markdown', md: 'markdown',
	mdoc: 'html', mdown: 'markdown', mdtext: 'markdown',
	mdtxt: 'markdown', mdwn: 'markdown', mdx: 'mdx',
	mg: 'm3', mjs: 'javascript', mkd: 'markdown',
	mkdn: 'markdown', ml: 'fsharp', mligo: 'cameligo',
	mli: 'fsharp', msdax: 'msdax', mts: 'typescript',
	opf: 'xml', p: 'pascal', pas: 'pascal',
	php: 'php', php4: 'php', php5: 'php',
	phtml: 'php', pla: 'pla', pl: 'perl',
	pm: 'perl', pp: 'pascal', pq: 'powerquery',
	pqm: 'powerquery', properties: 'ini', props: 'xml',
	proto: 'proto', ps1: 'powershell', psd1: 'powershell',
	psm1: 'powershell', pug: 'pug', py: 'python',
	pyw: 'python', qs: 'qsharp', r: 'r',
	rb: 'ruby', rbx: 'ruby', redis: 'redis',
	rhistory: 'r', rjs: 'ruby', rkt: 'scheme',
	rlib: 'rust', rmd: 'r', rprofile: 'r',
	rpy: 'python', rq: 'sparql', rs: 'rust',
	rst: 'restructuredtext', rt: 'r', s: 'mips',
	sats: 'postiats', sb: 'sb', sbt: 'scala',
	sc: 'scala', scala: 'scala', sch: 'scheme',
	scm: 'scheme', scss: 'scss', sh: 'shell',
	shtml: 'html', sol: 'sol', sparql: 'sparql',
	sql: 'sql', ss: 'scheme', st: 'st',
	sv: 'systemverilog', svg: 'xml', svgz: 'xml',
	svh: 'systemverilog', svelte: 'html', swift: 'swift',
	targets: 'xml', tcdut: 'st', tcgvl: 'st',
	tcio: 'st', tcl: 'tcl', tcpou: 'st',
	tf: 'hcl', tfvars: 'hcl', toml: 'ini',
	ts: 'typescript', tsp: 'typespec', tsx: 'typescript',
	twig: 'twig', v: 'verilog', vb: 'vb',
	vh: 'verilog', vue: 'html', wgsl: 'wgsl',
	wxi: 'xml', wxl: 'xml', wxs: 'xml',
	xaml: 'xml', xhtml: 'html', xml: 'xml',
	xsd: 'xml', xsl: 'xml', xslt: 'xml',
	yaml: 'yaml', yml: 'yaml',
};

/** 无扩展名文件名（小写）到 language id 的映射（Dockerfile / Gemfile 这类只靠文件名识别） */
const FILENAME_TO_LANGUAGE: Readonly<Record<string, string>> = {
	'.editorconfig': 'ini',
	'.gitattributes': 'ini',
	'.gitconfig': 'ini',
	config: 'ini',
	gemfile: 'ruby',
	jakefile: 'javascript',
	rakefile: 'ruby',
};

/** 文件名前缀（小写）到 language id 的映射，覆盖 Dockerfile.dev / .env.local 这类带后缀的变体 */
const PREFIX_TO_LANGUAGE: ReadonlyArray<readonly [string, string]> = [
	['dockerfile', 'dockerfile'],
	['.env', 'ini'],
];

/** 取路径的文件名部分，同时兼容 / 与 \ 分隔符 */
function baseNameOf(filePath: string): string {
	const parts = filePath.split(/[/\\]/);
	return parts[parts.length - 1] ?? '';
}

/** 取小写扩展名（不含点）；以点开头或未含点的文件名返回空串 */
function extensionOf(fileName: string): string {
	const dot = fileName.lastIndexOf('.');
	return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : '';
}

/**
 * 解析路径对应的 Monaco language id。
 * 命中顺序：特殊文件名 → 文件名前缀 → 扩展名 → 兜底 plaintext。
 */
export function languageFromPath(filePath: string): string {
	const base = baseNameOf(filePath).toLowerCase();
	const byName = FILENAME_TO_LANGUAGE[base];
	if (byName) {
		return byName;
	}
	for (const [prefix, language] of PREFIX_TO_LANGUAGE) {
		if (base.startsWith(prefix)) {
			return language;
		}
	}
	return EXT_TO_LANGUAGE[extensionOf(base)] ?? PLAINTEXT_LANGUAGE;
}
