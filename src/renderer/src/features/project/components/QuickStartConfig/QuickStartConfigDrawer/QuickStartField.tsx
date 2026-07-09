import React from 'react';
import { QuickStart } from '../../../../../../../main/utils/nodeServer/types/project/basicsTypes';
import { QuickGridLayout } from './QuickGridLayout';

type QuickStartFieldProps = {
  value?: QuickStart[];
  onChange?: (data: QuickStart[]) => void;
};

export const QuickStartField = ({
  value = [],
  onChange,
}: QuickStartFieldProps) => {
  return <QuickGridLayout isDraggable value={value} onChange={onChange} />;
};
