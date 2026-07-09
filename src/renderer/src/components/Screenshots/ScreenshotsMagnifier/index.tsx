import React, {
	memo,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import useLang from "../hooks/useLang";
import useStore from "../hooks/useStore";
import { Position } from "../types";
import { 
	MagnifierContainer, 
	MagnifierBody, 
	MagnifierCanvas, 
	MagnifierFooter, 
	MagnifierFooterItem 
} from "./styles";

export interface ScreenshotsMagnifierProps {
	x: number;
	y: number;
}

const magnifierWidth = 100;
const magnifierHeight = 80;

export default memo(function ScreenshotsMagnifier({
	x,
	y,
}: ScreenshotsMagnifierProps) {
	const { width, height, image } = useStore();
	const lang = useLang();
	const [position, setPosition] = useState<Position | null>(null);
	const elRef = useRef<HTMLDivElement>(null);
	const canvasRef = useRef<HTMLCanvasElement>(null);
	const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
	const [rgb, setRgb] = useState("000000");

	useLayoutEffect(() => {
		if (!elRef.current) {
			return;
		}
		const elRect = elRef.current.getBoundingClientRect();
		let tx = x + 20;
		let ty = y + 20;
		if (tx + elRect.width > width) {
			tx = x - elRect.width - 20;
		}
		if (ty + elRect.height > height) {
			ty = y - elRect.height - 20;
		}

		if (tx < 0) {
			tx = 0;
		}
		if (ty < 0) {
			ty = 0;
		}
		setPosition({
			x: tx,
			y: ty,
		});
	}, [width, height, x, y]);

	useEffect(() => {
		if (!image || !canvasRef.current) {
			ctxRef.current = null;
			return;
		}

		if (!ctxRef.current) {
			ctxRef.current = canvasRef.current.getContext("2d");
		}
		if (!ctxRef.current) {
			return;
		}

		const ctx = ctxRef.current;
		ctx.clearRect(0, 0, magnifierWidth, magnifierHeight);
		const rx = image.naturalWidth / width;
		const ry = image.naturalHeight / height;
		// 显示原图比例
		ctx.drawImage(
			image,
			x * rx - magnifierWidth / 2,
			y * ry - magnifierHeight / 2,
			magnifierWidth,
			magnifierHeight,
			0,
			0,
			magnifierWidth,
			magnifierHeight,
		);
		const { data } = ctx.getImageData(
			Math.floor(magnifierWidth / 2),
			Math.floor(magnifierHeight / 2),
			1,
			1,
		);
		const hex = Array.from(data.slice(0, 3))
			.map((val) => (val >= 16 ? val.toString(16) : `0${val.toString(16)}`))
			.join("")
			.toUpperCase();

		setRgb(hex);
	}, [width, height, image, x, y]);

	return (
		<MagnifierContainer
			ref={elRef}
			style={{
				transform: `translate(${position?.x}px, ${position?.y}px)`,
			}}
		>
			<MagnifierBody>
				<MagnifierCanvas
					ref={canvasRef}
					width={magnifierWidth}
					height={magnifierHeight}
				/>
			</MagnifierBody>
			<MagnifierFooter>
				<MagnifierFooterItem>
					{lang.magnifier_position_label}: ({x},{y})
				</MagnifierFooterItem>
				<MagnifierFooterItem>RGB: #{rgb}</MagnifierFooterItem>
			</MagnifierFooter>
		</MagnifierContainer>
	);
});
