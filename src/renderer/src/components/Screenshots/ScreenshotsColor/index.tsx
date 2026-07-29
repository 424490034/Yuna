import React, { memo, ReactElement, useCallback } from "react";
import { ColorContainer, ColorItem } from "./styles";

export interface ColorProps {
	value: string;
	onChange: (value: string) => void;
}

export default memo(function ScreenshotsColor({
	value,
	onChange,
// eslint-disable-next-line @typescript-eslint/no-explicit-any
}: ColorProps): ReactElement<any> {
	const colors = [
		"#ee5126",
		"#fceb4d",
		"#90e746",
		"#51c0fa",
		"#7a7a7a",
		"#ffffff",
	];

	const handleColorChange = useCallback((color: string) => {
		if (onChange) {
			onChange(color);
		}
	}, [onChange]);

	return (
		<ColorContainer>
			{colors.map((color) => {
				return (
					<ColorItem
						key={color}
						active={color === value}
						style={{ backgroundColor: color }}
						onClick={() => handleColorChange(color)}
					/>
				);
			})}
		</ColorContainer>
	);
});
