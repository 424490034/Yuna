/**
 * lspQueryTypes — 语义查询的入参契约。
 *
 * 与服务实现分离，便于查询执行器、RPC 入口与渲染层共享同一形状。
 */

/** 支持的语义查询类型 */
export type LspQueryKind =
	| 'completion'
	| 'hover'
	| 'definition'
	| 'typeDefinition'
	| 'implementation'
	| 'references'
	| 'rename'
	| 'codeAction'
	| 'formatting'
	| 'documentSymbol';

/** 语义查询入参（line / character 均为 1 起始，与编辑器口径一致） */
export interface LspQueryInput {
	/** 工作区根绝对路径 */
	workspaceRoot: string;
	/** 目标文件绝对路径 */
	filePath: string;
	/** 查询类型 */
	kind: LspQueryKind;
	/** 行号（1 起始） */
	line: number;
	/** 列号（1 起始） */
	character: number;
	/** 新名称（rename 使用） */
	newName?: string;
	/** 选中区间结束行（1 起始；codeAction 使用） */
	endLine?: number;
	/** 选中区间结束列（1 起始；codeAction 使用） */
	endCharacter?: number;
	/** 代码操作 kind 过滤（如 source / source.organizeImports） */
	only?: string[];
	/** 文档全文（格式化缩进探测使用） */
	content?: string;
}
