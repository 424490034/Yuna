/**
 * SCM 标题动作菜单工具：远端引用拆分与远程标签目标编码。
 */

/** 远程标签目标分隔符（引用名不会包含该控制字符） */
const REMOTE_TAG_SEPARATOR = '\u001f';

/** 拆分结果（无法识别远端时 remote 为空串） */
export interface ScmRemoteRefParts {
	/** 远端名称 */
	remote: string;
	/** 远端分支短名 */
	branch: string;
}

/** 拆分远端引用：origin/feature/x → remote=origin、branch=feature/x */
export function splitRemoteRef(ref: string): ScmRemoteRefParts {
	const text = ref.trim();
	const index = text.indexOf('/');
	if (index <= 0 || index === text.length - 1) {
		return { remote: '', branch: text };
	}
	return { remote: text.slice(0, index), branch: text.slice(index + 1) };
}

/** 取远端引用的本地短名（首个 / 之后的全部内容） */
export function shortLocalName(ref: string): string {
	return splitRemoteRef(ref).branch;
}

/** 编码远程标签目标（配合解码用于选择器提交值） */
export function encodeRemoteTagTarget(remote: string, name: string): string {
	return `${remote}${REMOTE_TAG_SEPARATOR}${name}`;
}

/** 解码远程标签目标；格式非法时回退空串 */
export function decodeRemoteTagTarget(value: string): { remote: string; name: string } {
	const index = value.indexOf(REMOTE_TAG_SEPARATOR);
	if (index <= 0 || index === value.length - 1) {
		return { remote: '', name: '' };
	}
	return {
		remote: value.slice(0, index),
		name: value.slice(index + 1),
	};
}
