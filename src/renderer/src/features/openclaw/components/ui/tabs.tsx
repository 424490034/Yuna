/**
 * Tabs Component
 * 基于 antd Tabs 组件封装，保持与原有API兼容
 */
import * as React from 'react';
import { Tabs as AntdTabs, TabsProps as AntdTabsProps } from 'antd';

interface TabsProps extends AntdTabsProps {
  ref?: React.Ref<HTMLDivElement>;
}

const Tabs = React.forwardRef<HTMLDivElement, TabsProps>(
  ({ className, style, ...props }, ref) => {
    return (
      <div ref={ref} className={className} style={style}>
        <AntdTabs {...props} />
      </div>
    );
  }
);
Tabs.displayName = 'Tabs';

interface TabsListProps extends React.HTMLAttributes<HTMLDivElement> {
  ref?: React.Ref<HTMLDivElement>;
}

const TabsList = React.forwardRef<HTMLDivElement, TabsListProps>(
  ({ className, style, children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={className}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: '6px',
          padding: '4px',
          background: 'rgba(0, 0, 0, 0.04)',
          ...style,
        }}
        {...props}
      >
        {children}
      </div>
    );
  }
);
TabsList.displayName = 'TabsList';

interface TabsTriggerProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: string;
  ref?: React.Ref<HTMLDivElement>;
}

const TabsTrigger = React.forwardRef<HTMLDivElement, TabsTriggerProps>(
  ({ className, style, children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={className}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '6px 12px',
          fontSize: '14px',
          fontWeight: 500,
          borderRadius: '4px',
          cursor: 'pointer',
          transition: 'all 0.2s',
          ...style,
        }}
        {...props}
      >
        {children}
      </div>
    );
  }
);
TabsTrigger.displayName = 'TabsTrigger';

interface TabsContentProps extends React.HTMLAttributes<HTMLDivElement> {
  value?: string;
  ref?: React.Ref<HTMLDivElement>;
}

const TabsContent = React.forwardRef<HTMLDivElement, TabsContentProps>(
  ({ className, style, children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={className}
        style={{
          marginTop: '8px',
          ...style,
        }}
        {...props}
      >
        {children}
      </div>
    );
  }
);
TabsContent.displayName = 'TabsContent';

export { Tabs, TabsList, TabsTrigger, TabsContent };
