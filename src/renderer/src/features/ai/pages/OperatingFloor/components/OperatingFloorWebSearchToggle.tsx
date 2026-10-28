// info OperatingFloor 联网开关：senderPrefix 内的受控按钮，仅回传下一次状态
import { GlobalOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import { FontSize } from '../../../../../styles/FontSize';
import { Spacing } from '../../../../../styles/Spacing';

/** 联网开关 Props（受控组件，不持有本地状态） */
export interface OperatingFloorWebSearchToggleProps {
	/** 当前是否允许联网 */
	value: boolean;
	/** 下一次状态回传 */
	onChange: (next: boolean) => void;
	/** 是否禁用 */
	disabled?: boolean;
	/** 按钮文案 */
	label?: string;
}

// info 按钮外观随开关态切换，颜色统一取自设计令牌
const ToggleButton = styled(Button)<{ $active: boolean }>`
	display: inline-flex;
	align-items: center;
	gap: ${Spacing.XS};
	height: 24px;
	padding: 0 ${Spacing.SM};
	font-size: ${FontSize.Small};
	color: ${({ $active }) => ($active ? Color.Primary : Color.TextSecondary)};
	background: ${({ $active }) => ($active ? Color.PrimaryLight : Color.Transparent)};
	border-radius: 12px;

	&:hover {
		color: ${Color.Primary} !important;
		background: ${Color.PrimaryLight} !important;
	}
`;

/**
 * OperatingFloor 联网开关
 * 受控组件：点击后只回传翻转值，状态由宿主 hook 维护。
 * @param props 开关属性
 */
export function OperatingFloorWebSearchToggle({
	value,
	onChange,
	disabled = false,
	label = '联网',
}: OperatingFloorWebSearchToggleProps) {
	/** 点击回传翻转后的状态 */
	const handleClick = (): void => {
		onChange(!value);
	};

	return (
		<ToggleButton
			type="text"
			size="small"
			$active={value}
			disabled={disabled}
			aria-pressed={value}
			onClick={handleClick}
		>
			<GlobalOutlined />
			{label}
		</ToggleButton>
	);
}
