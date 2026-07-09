import React from 'react';
import { Popover as AntdPopover, PopoverProps as AntdPopoverProps } from 'antd';
import { useWindowWrapperConfigContext } from '../providers/windowWrapperConfig';

type PopoverProps = AntdPopoverProps;

export const Popover = (props: PopoverProps) => {
  const { containerId } = useWindowWrapperConfigContext();

  return (
    <AntdPopover
      getPopupContainer={() =>
        containerId
          ? (document.querySelector(`#${containerId}`) as HTMLElement)
          : document.body
      }
      arrow={false}
      {...props}
    />
  );
};
