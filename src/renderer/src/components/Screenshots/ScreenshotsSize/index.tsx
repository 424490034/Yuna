import React, { memo, ReactElement, useCallback } from "react";
import { SizeContainer, SizeItem, SizePointer } from "./styles";

export interface SizeProps {
	value: number;
	onChange: (value: number) => void;
}

export default memo(function ScreenshotsSize({
	value,
	onChange,
// eslint-disable-next-line @typescript-eslint/no-explicit-any
}: SizeProps): ReactElement<any> {
	const sizes = [3, 6, 9];

	const handleSizeChange = useCallback((size: number) => {
		if (onChange) {
			onChange(size);
		}
	}, [onChange]);

	return (
		<SizeContainer>
			{sizes.map((size) => {
				const isActive = size === value;

				return (
					<SizeItem
						key={size}
						active={isActive}
						onClick={() => handleSizeChange(size)}
					>
						<SizePointer
							active={isActive}
							style={{
								width: size * 1.8,
								height: size * 1.8,
							}}
						/>
					</SizeItem>
				);
			})}
		</SizeContainer>
	);
});
