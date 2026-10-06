import { languageFromPath, PLAINTEXT_LANGUAGE } from '../languageFromExt';

/**
 * 内置语言 → 代表性文件名。
 * 覆盖全部可由扩展名到达的内置语言；mysql / pgsql / redshift 未声明扩展名，无法由文件名推断，故不在列。
 */
const SAMPLES: ReadonlyArray<readonly [string, string]> = [
	['abap', 'a.abap'],
	['apex', 'a.cls'],
	['azcli', 'a.azcli'],
	['bat', 'a.bat'],
	['bicep', 'a.bicep'],
	['cameligo', 'a.mligo'],
	['clojure', 'a.clj'],
	['coffeescript', 'a.coffee'],
	['c', 'a.c'],
	['cpp', 'a.cpp'],
	['csharp', 'a.cs'],
	['csp', 'a.csp'],
	['css', 'a.css'],
	['cypher', 'a.cypher'],
	['dart', 'a.dart'],
	['dockerfile', 'a.dockerfile'],
	['ecl', 'a.ecl'],
	['elixir', 'a.ex'],
	['flow9', 'a.flow'],
	['freemarker2', 'a.ftl'],
	['fsharp', 'a.fs'],
	['go', 'a.go'],
	['graphql', 'a.graphql'],
	['handlebars', 'a.hbs'],
	['hcl', 'a.tf'],
	['html', 'a.html'],
	['ini', 'a.ini'],
	['java', 'a.java'],
	['javascript', 'a.js'],
	['json', 'a.json'],
	['julia', 'a.jl'],
	['kotlin', 'a.kt'],
	['less', 'a.less'],
	['lexon', 'a.lex'],
	['liquid', 'a.liquid'],
	['lua', 'a.lua'],
	['m3', 'a.m3'],
	['markdown', 'a.md'],
	['mdx', 'a.mdx'],
	['mips', 'a.s'],
	['msdax', 'a.dax'],
	['objective-c', 'a.m'],
	['pascal', 'a.pas'],
	['pascaligo', 'a.ligo'],
	['perl', 'a.pl'],
	['php', 'a.php'],
	['pla', 'a.pla'],
	['postiats', 'a.dats'],
	['powerquery', 'a.pq'],
	['powershell', 'a.ps1'],
	['proto', 'a.proto'],
	['pug', 'a.pug'],
	['python', 'a.py'],
	['qsharp', 'a.qs'],
	['r', 'a.r'],
	['razor', 'a.cshtml'],
	['redis', 'a.redis'],
	['restructuredtext', 'a.rst'],
	['ruby', 'a.rb'],
	['rust', 'a.rs'],
	['sb', 'a.sb'],
	['scala', 'a.scala'],
	['scheme', 'a.scm'],
	['scss', 'a.scss'],
	['shell', 'a.sh'],
	['sol', 'a.sol'],
	['sophia', 'a.aes'],
	['sparql', 'a.rq'],
	['sql', 'a.sql'],
	['st', 'a.st'],
	['swift', 'a.swift'],
	['systemverilog', 'a.sv'],
	['verilog', 'a.v'],
	['tcl', 'a.tcl'],
	['twig', 'a.twig'],
	['typescript', 'a.ts'],
	['typespec', 'a.tsp'],
	['vb', 'a.vb'],
	['wgsl', 'a.wgsl'],
	['xml', 'a.xml'],
	['yaml', 'a.yml'],
];

describe('languageFromPath 扩展名映射', () => {
	it('全部内置语言均可由代表性扩展名识别', () => {
		const mismatched = SAMPLES.filter(([language, file]) => languageFromPath(file) !== language).map(
			([language, file]) => `${file} → ${languageFromPath(file)}（期望 ${language}）`
		);
		expect(mismatched).toEqual([]);
	});

	it('仅靠文件名的内置语言可被识别', () => {
		expect(languageFromPath('Dockerfile')).toBe('dockerfile');
		expect(languageFromPath('sub/dir/Gemfile')).toBe('ruby');
		expect(languageFromPath('Rakefile')).toBe('ruby');
		expect(languageFromPath('Jakefile')).toBe('javascript');
		expect(languageFromPath('config')).toBe('ini');
		expect(languageFromPath('.editorconfig')).toBe('ini');
		expect(languageFromPath('.gitattributes')).toBe('ini');
		expect(languageFromPath('.gitconfig')).toBe('ini');
	});

	it('带后缀的变体由文件名前缀识别', () => {
		expect(languageFromPath('Dockerfile.dev')).toBe('dockerfile');
		expect(languageFromPath('Dockerfile.prod')).toBe('dockerfile');
		expect(languageFromPath('.env')).toBe('ini');
		expect(languageFromPath('.env.local')).toBe('ini');
		expect(languageFromPath('.env.development')).toBe('ini');
	});
});

describe('languageFromPath 项目补充映射', () => {
	it('内置语言未覆盖的常见文件按约定映射', () => {
		expect(languageFromPath('App.vue')).toBe('html');
		expect(languageFromPath('App.svelte')).toBe('html');
		expect(languageFromPath('notebook.ipynb')).toBe('json');
		expect(languageFromPath('Cargo.toml')).toBe('ini');
		expect(languageFromPath('tsconfig.jsonc')).toBe('json');
		expect(languageFromPath('capture.har')).toBe('json');
	});
});

describe('languageFromPath 冲突与优先级', () => {
	it('同名扩展被多语言声明时按表内固定取舍', () => {
		expect(languageFromPath('unit.pp')).toBe('pascal');
		expect(languageFromPath('main.m')).toBe('objective-c');
		expect(languageFromPath('boot.s')).toBe('mips');
		expect(languageFromPath('gate.v')).toBe('verilog');
		expect(languageFromPath('types.ml')).toBe('fsharp');
	});

	it('文件名优先于扩展名', () => {
		expect(languageFromPath('config')).toBe('ini');
		expect(languageFromPath('app.config')).toBe('xml');
	});
});

describe('languageFromPath 兜底与路径形态', () => {
	it('未识别扩展名与无扩展名文件回落纯文本', () => {
		expect(languageFromPath('data.unknownext')).toBe(PLAINTEXT_LANGUAGE);
		expect(languageFromPath('Makefile')).toBe(PLAINTEXT_LANGUAGE);
		expect(languageFromPath('LICENSE')).toBe(PLAINTEXT_LANGUAGE);
		expect(languageFromPath('')).toBe(PLAINTEXT_LANGUAGE);
		expect(languageFromPath('src/')).toBe(PLAINTEXT_LANGUAGE);
	});

	it('兼容 Windows 反斜杠路径与大小写差异', () => {
		expect(languageFromPath('C:\\proj\\src\\a.ts')).toBe('typescript');
		expect(languageFromPath('src/a.TS')).toBe('typescript');
		expect(languageFromPath('D:/x/DOCKERFILE.dev')).toBe('dockerfile');
		expect(languageFromPath('src/App.VUE')).toBe('html');
	});
});
