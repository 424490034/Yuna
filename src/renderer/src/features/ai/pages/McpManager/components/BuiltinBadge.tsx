// info 内置 server 角标组件
// info 用于在卡片上标识进程内自研 server

import React from 'react';
import { Tag } from 'antd';

// info 内置角标
export const BuiltinBadge: React.FC = () => {
  // info 展示「内置」标识
  return <Tag color="primary" style={{ margin: 0, fontSize: 10, lineHeight: '18px' }}>内置</Tag>;
};