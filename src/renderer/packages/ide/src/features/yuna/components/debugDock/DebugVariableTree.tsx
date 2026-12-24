// info Dock 变量树：递归渲染 tree.nodes[].children，惰性节点按 variablesReference 展开
// info 展开状态由各行本地维护，父级合并子节点后自动展示

import { useCallback, useState } from 'react';
import type { DapVariableNode } from '../../../../../../agent-chat/src/apis/dap';
import { useI18n } from '../../../../../../agent-chat/src/i18n';
import { EmptyHint, ExpandButton, List, MonoText, MutedText, TreeIndent, TreeRow } from './debugDock.styles';
import { variableNodeKey } from './debugDockUtils';

/** 变量树 props */
export interface DebugVariableTreeProps {
	/** 根节点列表 */
	nodes: DapVariableNode[];
	/** 正在展开的变量引用 */
	expandingReference: number | null;
	/** 展开子节点 */
	onExpand: (reference: number) => void;
}

/** 单行变量节点 props */
interface VariableRowProps {
	/** 节点 */
	node: DapVariableNode;
	/** 层级 */
	depth: number;
	/** 节点路径（稳定 key 用） */
	path: string;
	/** 正在展开的变量引用 */
	expandingReference: number | null;
	/** 展开子节点 */
	onExpand: (reference: number) => void;
}

/** 单行变量节点 */
function VariableRow(props: VariableRowProps) {
	const { node, depth, path, expandingReference, onExpand } = props;
	// info 已有子节点时默认展开
	const [open, setOpen] = useState(node.children !== undefined && node.children.length > 0);
	// info 是否可展开
	const expandable = node.variablesReference > 0;
	// info 当前已加载子节点
	const children = node.children ?? [];
	// info 切换展开（未加载时触发惰性拉取）
	const handleToggle = useCallback(() => {
		if (!expandable) return;
		const next = !open;
		setOpen(next);
		if (next && children.length === 0 && expandingReference !== node.variablesReference) {
			onExpand(node.variablesReference);
		}
	}, [expandable, open, children.length, expandingReference, node.variablesReference, onExpand]);

	return (
		<>
			<TreeRow $depth={depth}>
				{expandable ? (
					<ExpandButton type="button" onClick={handleToggle} aria-label={node.name}>
						{open ? '▾' : '▸'}
					</ExpandButton>
				) : (
					<TreeIndent />
				)}
				<MonoText>{node.name}</MonoText>
				{node.type ? <MutedText>{node.type}</MutedText> : null}
				<MonoText title={node.value}>{node.value}</MonoText>
			</TreeRow>
			{open && children.length > 0
				? children.map((child) => (
						<VariableRow
							key={variableNodeKey(path, child.name, child.variablesReference)}
							node={child}
							depth={depth + 1}
							path={`${path}/${child.name}`}
							expandingReference={expandingReference}
							onExpand={onExpand}
						/>
					))
				: null}
			{open && expandable && children.length === 0 && expandingReference === node.variablesReference ? (
				<TreeRow $depth={depth + 1}>
					<MutedText>…</MutedText>
				</TreeRow>
			) : null}
		</>
	);
}

/** 变量树 */
export function DebugVariableTree({ nodes, expandingReference, onExpand }: DebugVariableTreeProps) {
	const { t } = useI18n();
	if (nodes.length === 0) {
		return <EmptyHint>{t('agent.debug.noVariables')}</EmptyHint>;
	}
	return (
		<List>
			{nodes.map((node) => (
				<VariableRow
					key={variableNodeKey('', node.name, node.variablesReference)}
					node={node}
					depth={0}
					path={node.name}
					expandingReference={expandingReference}
					onExpand={onExpand}
				/>
			))}
		</List>
	);
}
