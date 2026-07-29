import React, {
  ReactElement,
  useRef,
  FocusEvent,
  useLayoutEffect,
  useState,
  memo,
  useCallback,
} from 'react';
import { createPortal } from 'react-dom';
import calculateNodeSize from './calculateNodeSize';
import { TextareaContainer } from './styles';

export interface TextInputProps {
  x: number;
  y: number;
  maxWidth: number;
  maxHeight: number;
  size: number;
  color: string;
  value: string;
  onChange: (value: string) => unknown;
  onBlur: (e: FocusEvent<HTMLTextAreaElement>) => unknown;
}

export default memo(function ScreenshotsTextarea({
  x,
  y,
  maxWidth,
  maxHeight,
  size,
  color,
  value,
  onChange,
  onBlur,
// eslint-disable-next-line @typescript-eslint/no-explicit-any
}: TextInputProps): ReactElement<any> {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);

  const getPopoverEl = () => {
    if (!popoverRef.current) {
      popoverRef.current = document.createElement('div');
    }
    return popoverRef.current;
  };

  useLayoutEffect(() => {
    if (popoverRef.current) {
      document.body.appendChild(popoverRef.current);
      requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    }

    return () => {
      popoverRef.current?.remove();
    };
  }, []);

  useLayoutEffect(() => {
    if (!textareaRef.current) {
      return;
    }

    const { width, height } = calculateNodeSize(
      textareaRef.current,
      value,
      maxWidth,
      maxHeight,
    );
    setWidth(width);
    setHeight(height);
  }, [value, maxWidth, maxHeight]);

  const minWidth = size + 100;
  const minHeight = size + 30;

  const handleChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    if (onChange) {
      onChange(e.target.value);
    }
  }, [onChange]);

  const handleBlur = useCallback((e: FocusEvent<HTMLTextAreaElement>) => {
    if (onBlur) {
      onBlur(e);
    }
  }, [onBlur]);

  return createPortal(
    <TextareaContainer
      ref={textareaRef}
      style={{
        color,
        width,
        height,
        maxWidth,
        maxHeight,
        minWidth,
        minHeight,
        fontSize: size,
        lineHeight: `${size}px`,
        transform: `translate(${x}px, ${y}px)`,
        borderColor: color,
      }}
      value={value}
      onChange={handleChange}
      onBlur={handleBlur}
    />,
    getPopoverEl(),
  );
});
