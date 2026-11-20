/**
 * BreadcrumbSymbolIcon — 面包屑符号种类图标：kind → codicon 字形（与 picker 共用映射）。
 */

import { symbolKindCodicon } from '../../utils/breadcrumbSymbols';
import type { SymbolCodiconName } from '../../utils/breadcrumbSymbols';

/** codicon 字形码位（官方 codiconsLibrary 原值） */
const SYMBOL_CODICON_CODES: Record<SymbolCodiconName, number> = {
	// 类
	'symbol-class': 0xeb5b,
	// 方法/函数
	'symbol-method': 0xea8c,
	// 变量
	'symbol-variable': 0xea88,
	// 属性
	'symbol-property': 0xeb65,
	// 字段
	'symbol-field': 0xeb5f,
	// 枚举
	'symbol-enum': 0xea95,
	// 枚举成员
	'symbol-enum-member': 0xeb5e,
	// 接口（回落 class 字形语义）
	'symbol-interface': 0xeb61,
	// 常量
	'symbol-constant': 0xeb5d,
	// 键
	'symbol-key': 0xea93,
	// 数组
	'symbol-array': 0xea8a,
	// 命名空间
	'symbol-namespace': 0xea8b,
};

/** 组件 props */
interface BreadcrumbSymbolIconProps {
	/** 符号种类（语言服务 kind 字符串） */
	kind: string;
}

/** 面包屑符号图标（14px codicon 字形） */
export function BreadcrumbSymbolIcon({ kind }: BreadcrumbSymbolIconProps) {
	const name = symbolKindCodicon(kind);
	return (
		<span className="ref-editor-bc-symicon" aria-hidden>
			{String.fromCharCode(SYMBOL_CODICON_CODES[name])}
		</span>
	);
}
