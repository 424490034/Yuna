import React, { useCallback } from 'react';
import { useDispatch } from 'react-redux';

type WinContentWrapperProps = {
  customRef?: React.LegacyRef<HTMLDivElement>;
  action: string;
  onClick?: (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => void;
} & React.DetailedHTMLProps<
  React.HTMLAttributes<HTMLDivElement>,
  HTMLDivElement
>;

export const WinContentWrapper = ({
  action,
  onClick,
  children,
  customRef,
  ...props
}: WinContentWrapperProps) => {
  const dispatch = useDispatch();

  const handleContentClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
      dispatch({
        type: action,
        payload: 'front',
      });

      onClick?.(e);
    },
    [dispatch, action, onClick],
  );

  return (
    <div ref={customRef} onClick={handleContentClick} {...props}>
      {children}
    </div>
  );
};
