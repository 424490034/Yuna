import { memo, type ReactNode } from 'react';

/**
 * SCM 树行前置缩进：depth 层层级参考线（每层 8px）+ 16px twistie 槽。
 * 目录行在 twistie 槽放展开箭头，文件行留空槽；内容起点 = 16 + depth*8。
 */
export const ScmTreeIndent = memo(function ScmTreeIndent({ depth, twistie }: { depth: number; twistie?: ReactNode }) {
	// info depth < 0：平铺列表模式不缩进、不占 twistie 槽
	if (depth < 0) {
		return null;
	}
	return (
		<>
			{depth > 0
				? Array.from({ length: depth }, (_, i) => <span key={i} className="ref-scm-tl-guide" aria-hidden />)
				: null}
			<span className="ref-scm-tl-twistie">{twistie ?? null}</span>
		</>
	);
});
