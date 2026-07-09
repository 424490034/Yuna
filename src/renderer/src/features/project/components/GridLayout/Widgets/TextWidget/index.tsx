import React from 'react';
import { WidgetType } from '../../consts';

type TextWidgetProps = {
  type: WidgetType;
};

export const TextWidget = ({ type }: TextWidgetProps) => {
  return <div>{type}</div>;
};
