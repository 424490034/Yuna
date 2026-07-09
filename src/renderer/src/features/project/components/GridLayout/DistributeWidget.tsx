import { TextWidget } from './Widgets/TextWidget';
import React, { useMemo } from 'react';
import { WidgetContentType, WidgetType } from './consts';
import { DescWidget } from './Widgets/DescWidget';
import { EmptyWidget } from './Widgets/EmptyWidget';

type DistributeWidgetProps = {
  type: WidgetType;
  contentType: WidgetContentType;
};

export const DistributeWidget = ({
  type,
  contentType,
}: DistributeWidgetProps) => {
  return useMemo(() => {
    const distributeWidget = {
      [WidgetContentType.TextWidget]: <TextWidget type={type} />,
      [WidgetContentType.InfoWidget]: <DescWidget />,
      [WidgetContentType.EmptyWidget]: <EmptyWidget />,
    };

    return distributeWidget[contentType];
  }, [contentType, type]);
};
