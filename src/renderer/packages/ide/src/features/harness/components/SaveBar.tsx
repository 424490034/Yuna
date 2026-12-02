/**
 * 保存条：仅在「有改动 / 保存中 / 保存失败」时可见
 */
import React from 'react';

/** 保存条 Props */
export interface SaveBarProps {
	/** 是否有未保存改动 */
	dirty: boolean;
	/** 是否保存中 */
	saving?: boolean;
	/** 保存失败文案 */
	error?: string;
	/** 保存动作 */
	onSave: () => void;
	/** 放弃改动 */
	onReset?: () => void;
}

/**
 * 保存条组件（无改动且无失败时完全不渲染，保持界面安静）。
 */
export const SaveBar: React.FC<SaveBarProps> = ({ dirty, saving, error, onSave, onReset }) => {
	// info 三态之外一律不占位
	if (!dirty && !saving && !error) {
		return null;
	}
	return (
		<div className="harness-savebar">
			<span className={error ? 'harness-savebar-text is-error' : 'harness-savebar-text'}>
				{error ?? (saving ? '正在保存…' : '有未保存的改动')}
			</span>
			<div className="harness-savebar-actions">
				{onReset ? (
					<button type="button" className="harness-textbtn" onClick={onReset} disabled={saving}>
						放弃
					</button>
				) : null}
				<button type="button" className="harness-send" onClick={onSave} disabled={saving || !dirty}>
					{saving ? '保存中…' : '保存'}
				</button>
			</div>
		</div>
	);
};

