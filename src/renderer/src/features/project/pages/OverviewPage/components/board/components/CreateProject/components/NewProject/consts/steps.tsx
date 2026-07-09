import React from 'react';
import {
  HomeOutlined,
  LaptopOutlined,
  CheckCircleOutlined,
} from '@ant-design/icons';

export enum NewProjectStepsKeys {
  RemotePull = 'REMOTE_PULL',
  BasicsConfig = 'BASICS_CONFIG',
  Success = 'SUCCESS',
}

export const NewProjectStepsDict = {
  [NewProjectStepsKeys.RemotePull]: '仓库拉取/选择',
  [NewProjectStepsKeys.BasicsConfig]: '基础项目配置',
  [NewProjectStepsKeys.Success]: '完成配置',
};

export const NewProjectStepsOptions = [
  {
    title: NewProjectStepsDict[NewProjectStepsKeys.RemotePull],
    icon: <HomeOutlined />,
  },
  {
    title: NewProjectStepsDict[NewProjectStepsKeys.BasicsConfig],
    icon: <LaptopOutlined />,
  },
  {
    title: NewProjectStepsDict[NewProjectStepsKeys.Success],
    icon: <CheckCircleOutlined />,
  },
];
