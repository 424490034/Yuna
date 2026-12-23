/**
 * ScmCommitDiffFileList — 提交级多文件差异的左侧变更文件列表（状态徽标 + 选中态）。
 */

import { useI18n } from '../../../../../../../../agent-chat/src/i18n';
import { FileTypeIcon } from '../../../../../../../../agent-chat/src/components/common/fileTypeIcons';
import { commitStatusBadgeClass } from '../../scmShared';
import type { GraphFileChange } from '../../../../../../../../agent-chat/src/components/sidebar/scm/graph/types';

/** 文件列表属性 */
export interface ScmCommitDiffFileListProps {
	/** 变更文件列表 */
	files: readonly GraphFileChange[];
	/** 当前选中文件 */
	selectedRel: string;
	/** 选中文件回调 */
	onSelect(rel: string): void;
}

/** 取路径文件名 */
function basename(rel: string): string {
	const norm = rel.replace(/\\/g, '/');
	return norm.split('/').pop() ?? norm;
}

/** 取路径父目录（无目录时返回空串） */
function dirnameOf(rel: string): string {
	const norm = rel.replace(/\\/g, '/');
	const index = norm.lastIndexOf('/');
	return index < 0 ? '' : norm.slice(0, index);
}

/** 提交变更文件列表 */
export function ScmCommitDiffFileList({ files, selectedRel, onSelect }: ScmCommitDiffFileListProps) {
	const { t } = useI18n();

	return (
		<div className="ref-scm-multidiff-files" role="listbox" aria-label={t('scm.multiDiffTitle')}>
			{files.map((file) => {
				const name = basename(file.rel);
				const dir = dirnameOf(file.rel) || (file.renamedFrom ? `← ${file.renamedFrom}` : '');
				return (
					<button
						key={file.rel}
						type="button"
						role="option"
						aria-selected={file.rel === selectedRel}
						className={`ref-scm-multidiff-file ${file.rel === selectedRel ? 'is-selected' : ''}`}
						onClick={() => onSelect(file.rel)}
						title={file.rel}
					>
						<span className="ref-scm-multidiff-file-icon" aria-hidden>
							<FileTypeIcon fileName={name} isDirectory={false} />
						</span>
						<span className="ref-scm-multidiff-file-main">
							<span className="ref-scm-multidiff-file-name">{name}</span>
							<span className="ref-scm-multidiff-file-dir">{dir}</span>
						</span>
						<span className={`ref-scm-badge ${commitStatusBadgeClass(file.status)}`}>
							{file.status.trim().charAt(0) || '•'}
						</span>
					</button>
				);
			})}
		</div>
	);
}
