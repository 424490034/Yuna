/**
 * grep 折叠指示箭头：up 为收起态，否则展开态。
 */
interface Props {
	/** 是否朝上（收起态） */
	up: boolean;
}

/** 折叠指示箭头 */
export function AgentGrepChevron({ up }: Props) {
	return (
		<svg
			width="12"
			height="12"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="2.5"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
		>
			{up ? <path d="M18 15l-6-6-6 6" /> : <path d="M6 9l6 6 6-6" />}
		</svg>
	);
}
