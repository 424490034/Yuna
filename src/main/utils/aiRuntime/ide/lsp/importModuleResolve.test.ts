/**
 * importModuleResolve 单测：光标命中 import/export/require 模块说明符时的
 * 快速路径解析（不依赖 TS LanguageService program 构建，毫秒级返回）。
 */

import {
	extractModuleSpecifierAt,
	resolveModuleSpecifier,
} from './importModuleResolve';

describe('extractModuleSpecifierAt', () => {
	it('提取 import from 说明符（光标在说明符内）', () => {
		const content = `import { useEffect } from './hooks/useThing';\nconst x = 1;`;
		// 光标位于说明符内（0 起始线性偏移）
		const offset = content.indexOf("'./hooks/useThing'") + 5;
		const spec = extractModuleSpecifierAt(content, offset);
		expect(spec).toBe('./hooks/useThing');
	});

	it('提取 import 默认导入形式说明符', () => {
		const content = `import React from 'react';`;
		const offset = content.indexOf("'react'") + 2;
		expect(extractModuleSpecifierAt(content, offset)).toBe('react');
	});

	it('提取 export from 说明符', () => {
		const content = `export * from '../shared/consts';`;
		const offset = content.indexOf("'../shared/consts'") + 3;
		expect(extractModuleSpecifierAt(content, offset)).toBe('../shared/consts');
	});

	it('提取动态 import 说明符', () => {
		const content = `const m = await import('./lazy/mod');`;
		const offset = content.indexOf("'./lazy/mod'") + 4;
		expect(extractModuleSpecifierAt(content, offset)).toBe('./lazy/mod');
	});

	it('提取 require 调用说明符', () => {
		const content = `const fs = require('node:fs');`;
		const offset = content.indexOf("'node:fs'") + 2;
		expect(extractModuleSpecifierAt(content, offset)).toBe('node:fs');
	});

	it('光标不在说明符内返回 null', () => {
		const content = `import { useEffect } from './hooks/useThing';\nconst y = compute(a, b);`;
		const offset = content.indexOf('compute(');
		expect(extractModuleSpecifierAt(content, offset)).toBeNull();
	});

	it('裸 import 声明（side-effect import）', () => {
		const content = `import './styles/global.css';`;
		const offset = content.indexOf("'./styles/global.css'") + 3;
		expect(extractModuleSpecifierAt(content, offset)).toBe('./styles/global.css');
	});
});

describe('resolveModuleSpecifier', () => {
	// info Windows 语义 mock：path.resolve('/root/x') 会补当前盘符（如 D:\root\x），
	// 统一剥盘符后再比对，与实现 path.relative 输出（无盘符相对段）保持一致
	const exists = (abs: string): boolean => {
		const known = [
			'root/src/hooks/useThing.tsx',
			'root/src/shared/consts.ts',
			'root/src/lazy/mod.ts',
			'root/src/styles/global.css',
			'root/interfaces/shipper/src/utils/tools.ts',
		];
		const probe = abs.replace(/\\/g, '/').replace(/^[A-Za-z]:\//, '').replace(/^\//, '');
		return known.includes(probe);
	};

	it('相对路径解析命中 tsx 文件（省略扩展名）', () => {
		const r = resolveModuleSpecifier({
			spec: './hooks/useThing',
			fromAbs: 'D:/root/src/App.tsx',
			root: 'D:/root',
			paths: { '@/*': ['interfaces/shipper/src/*'] },
			exists,
		});
		expect(r).toBe('src/hooks/useThing.tsx');
	});

	it('相对路径显式扩展名直取', () => {
		const r = resolveModuleSpecifier({
			spec: './styles/global.css',
			fromAbs: 'D:/root/src/App.tsx',
			root: 'D:/root',
			paths: {},
			exists,
		});
		expect(r).toBe('src/styles/global.css');
	});

	it('tsconfig paths 别名命中', () => {
		const r = resolveModuleSpecifier({
			spec: '@/utils/tools',
			fromAbs: 'D:/root/src/App.tsx',
			root: 'D:/root',
			paths: { '@/*': ['interfaces/shipper/src/*'] },
			exists,
		});
		expect(r).toBe('interfaces/shipper/src/utils/tools.ts');
	});

	it('裸包名（node_modules）返回 null（不产出跳转）', () => {
		const r = resolveModuleSpecifier({
			spec: 'react',
			fromAbs: 'D:/root/src/App.tsx',
			root: 'D:/root',
			paths: {},
			exists,
		});
		expect(r).toBeNull();
	});

	it('解析不存在的文件返回 null', () => {
		const r = resolveModuleSpecifier({
			spec: './no/such/file',
			fromAbs: 'D:/root/src/App.tsx',
			root: 'D:/root',
			paths: {},
			exists: () => false,
		});
		expect(r).toBeNull();
	});

	it('多 paths 模式逐个尝试', () => {
		const r = resolveModuleSpecifier({
			spec: '@/utils/tools',
			fromAbs: 'D:/root/src/App.tsx',
			root: 'D:/root',
			paths: { '@/*': ['lib/fallback/*', 'interfaces/shipper/src/*'] },
			exists,
		});
		expect(r).toBe('interfaces/shipper/src/utils/tools.ts');
	});
});
