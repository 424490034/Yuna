import React, {
  memo,
  ReactElement,
  PointerEvent,
  ReactNode,
  useCallback,
} from 'react';
import ScreenshotsOption from '../ScreenshotsOption';
import { ButtonContainer } from './styles';

export interface ScreenshotsButtonProps {
  title: string;
  icon?: string;
  checked?: boolean;
  disabled?: boolean;
  option?: ReactNode;
  onClick?: (e: PointerEvent<HTMLDivElement>) => unknown;
  children?: ReactNode;
}

export default memo(function ScreenshotsButton({
  title,
  icon,
  checked,
  disabled,
  option,
  onClick,
  children,
// eslint-disable-next-line @typescript-eslint/no-explicit-any
}: ScreenshotsButtonProps): ReactElement<any> {
  const onButtonClick = useCallback(
    (e: PointerEvent<HTMLDivElement>) => {
      if (disabled || !onClick) {
        return;
      }
      onClick(e);
    },
    [disabled, onClick],
  );

  return (
    <ScreenshotsOption open={checked} content={option}>
      <ButtonContainer
        checked={checked}
        disabled={disabled}
        title={title}
        onClick={onButtonClick}
      >
        {children ? children : <span className={icon} />}
      </ButtonContainer>
    </ScreenshotsOption>
  );
});
