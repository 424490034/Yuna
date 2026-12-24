// 用户消息气泡：主对话与侧边对话同口径的已发送 user 消息外壳（button.ref-msg-user + UserMessageRich）
import { useMemo } from 'react';
import { UserMessageRich } from '../panel/UserMessageRich';
import { UserMessageMediaStrip, stripUserMediaSegments } from './UserMessageMediaStrip';
import { userMessageToSegments, type ComposerLineRange, type ComposerSegment } from '../../utils/composerSegments';
import { partsToSegments, type UserMessagePart } from '../../utils/messageParts';

export interface UserMessageBubbleProps {
	/** 消息文本或 wire 文本（预解析 segments 传入时可省略） */
	content?: string;
	/** 结构化消息 parts（存在时优先走 partsToSegments） */
	parts?: UserMessagePart[];
	/** 预解析 segments（主对话传入缓存结果，避免重复解析） */
	segments?: ComposerSegment[];
	/** 已知斜杠命令（主对话传入，侧边省略） */
	knownSlashCommands?: readonly string[];
	/** 点击文件 chip 打开工作区文件（需 stopPropagation 避免触发气泡点击） */
	onFileClick: (relPath: string, lineRange?: ComposerLineRange) => void;
	/** 点击粘贴附件 chip 预览全文（缺省不响应） */
	onPasteClick?: (name: string, text: string, lines: number) => void;
	/** 禁用点击（如回复生成期间） */
	disabled?: boolean;
	/** 原生 title 提示 */
	title?: string;
	/** 点击气泡（主对话 = 编辑重发；侧边省略 = 纯展示） */
	onClick?: () => void;
}

/** 已发送用户消息气泡：解析 segments 后复用主对话 UserMessageRich 渲染，主/侧唯一实现 */
export function UserMessageBubble({
	content,
	parts,
	segments,
	knownSlashCommands,
	onFileClick,
	onPasteClick,
	disabled,
	title,
	onClick,
}: UserMessageBubbleProps) {
	// info segments 解析：预解析优先 > parts 结构化 > wire 文本解析（与主对话 cachedUserMessageToSegments 同一优先级）
	const resolved = useMemo(() => {
		if (segments) {
			return segments;
		}
		if (parts && parts.length > 0) {
			return partsToSegments(parts);
		}
		return userMessageToSegments(content ?? '', undefined, knownSlashCommands);
	}, [segments, parts, content, knownSlashCommands]);
	// info 媒体文件段（图片/音频/视频）改由气泡上方媒体条展示，文本 chip 去掉以免重复
	const textSegments = useMemo(() => stripUserMediaSegments(resolved), [resolved]);
	return (
		<>
			<UserMessageMediaStrip segments={resolved} onOpenFile={(path) => onFileClick(path)} />
			<button
				type="button"
				className="ref-msg-user"
				disabled={disabled}
				title={title}
				onClick={onClick}
			>
				<UserMessageRich segments={textSegments} onFileClick={onFileClick} onPasteClick={onPasteClick} />
			</button>
		</>
	);
}
