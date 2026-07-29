import React, { memo, ReactElement, useCallback, useMemo } from "react";
import { 
	FontEditorContainer, 
	FontSizeSection, 
	FontColorSection, 
	FontLabel, 
	FontSizeSelect, 
	FontColors, 
	FontColorItem 
} from "./styles";

export interface FontEditorProps {
	fontSize: number;
	fontColor: string;
	onFontSizeChange: (value: number) => void;
	onFontColorChange: (value: string) => void;
}

export default memo(function ScreenshotsFontEditor({
	fontSize,
	fontColor,
	onFontSizeChange,
	onFontColorChange,
// eslint-disable-next-line @typescript-eslint/no-explicit-any
}: FontEditorProps): ReactElement<any> {
	const fontSizes = useMemo(() => [12, 14, 16, 18, 20, 24, 28, 32, 36, 48], []);
	const fontColors = useMemo(() => [
		"#000000",
		"#ffffff", 
		"#ee5126",
		"#fceb4d",
		"#90e746",
		"#51c0fa",
		"#7a7a7a",
		"#2c68ff",
	], []);

	const handleFontSizeChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
		const newSize = parseInt(e.target.value, 10);
		if (onFontSizeChange) onFontSizeChange(newSize);
	}, [onFontSizeChange]);

	const handleFontColorChange = useCallback((color: string) => {
		if (onFontColorChange) {
			onFontColorChange(color);
		}
	}, [onFontColorChange]);

	return (
		<FontEditorContainer>
			<FontSizeSection>
				<FontLabel>字体大小:</FontLabel>
				<FontSizeSelect 
					value={fontSize}
					onChange={handleFontSizeChange}
				>
					{fontSizes.map((size) => (
						<option key={size} value={size}>
							{size}px
						</option>
					))}
				</FontSizeSelect>
			</FontSizeSection>
			
			<FontColorSection>
				<FontLabel>字体颜色:</FontLabel>
				<FontColors>
					{fontColors.map((color) => {
						return (
							<FontColorItem
								key={color}
								active={color === fontColor}
								style={{ backgroundColor: color }}
								onClick={() => handleFontColorChange(color)}
								title={color}
							/>
						);
					})}
				</FontColors>
			</FontColorSection>
		</FontEditorContainer>
	);
});