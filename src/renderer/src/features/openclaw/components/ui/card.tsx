/**
 * Card Component
 * 柔和渐变+光效设计系统
 * 基于 antd Card 组件封装，保持与原有API兼容
 */
import * as React from 'react';
import { Card as AntdCard, CardProps as AntdCardProps } from 'antd';
import { CSSProperties } from 'react';

interface CardProps extends Omit<AntdCardProps, 'variant'> {
  ref?: React.Ref<HTMLDivElement>;
  variant?: 'default' | 'glass';
}

const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, style, variant = 'default', ...props }, ref) => {
    const getVariantStyle = (): CSSProperties => {
      if (variant === 'glass') {
        return {
          background: 'var(--glass-bg)',
          backdropFilter: 'var(--glass-blur)',
          WebkitBackdropFilter: 'var(--glass-blur)',
          border: '1px solid var(--glass-border)',
          boxShadow: 'var(--glass-shadow)',
        };
      }
      return {
        background: 'hsl(var(--card))',
        borderRadius: '12px',
        boxShadow: 'var(--shadow-primary)',
        transition: 'all var(--duration-normal) var(--ease-out)',
      };
    };

    return (
      <AntdCard
        ref={ref as React.Ref<HTMLDivElement>}
        className={className}
        style={{
          borderRadius: '12px',
          border: '1px solid hsl(var(--border) / 0.3)',
          boxShadow: 'var(--shadow-primary)',
          transition: 'all var(--duration-normal) var(--ease-out)',
          ...getVariantStyle(),
          ...style,
        }}
        bordered
        {...props}
      />
    );
  }
);
Card.displayName = 'Card';

interface CardHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  ref?: React.Ref<HTMLDivElement>;
}

const CardHeader = React.forwardRef<HTMLDivElement, CardHeaderProps>(
  ({ className, style, children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={className}
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          padding: '24px',
          ...style,
        }}
        {...props}
      >
        {children}
      </div>
    );
  }
);
CardHeader.displayName = 'CardHeader';

interface CardTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {
  ref?: React.Ref<HTMLHeadingElement>;
}

const CardTitle = React.forwardRef<HTMLHeadingElement, CardTitleProps>(
  ({ className, style, children, ...props }, ref) => {
    return (
      <h3
        ref={ref}
        className={className}
        style={{
          fontSize: '24px',
          fontWeight: 600,
          lineHeight: 1.2,
          letterSpacing: '-0.025em',
          margin: 0,
          color: 'hsl(var(--foreground))',
          ...style,
        }}
        {...props}
      >
        {children}
      </h3>
    );
  }
);
CardTitle.displayName = 'CardTitle';

interface CardDescriptionProps extends React.HTMLAttributes<HTMLParagraphElement> {
  ref?: React.Ref<HTMLParagraphElement>;
}

const CardDescription = React.forwardRef<HTMLParagraphElement, CardDescriptionProps>(
  ({ className, style, children, ...props }, ref) => {
    return (
      <p
        ref={ref}
        className={className}
        style={{
          fontSize: '14px',
          color: 'hsl(var(--muted-foreground))',
          margin: 0,
          ...style,
        }}
        {...props}
      >
        {children}
      </p>
    );
  }
);
CardDescription.displayName = 'CardDescription';

interface CardContentProps extends React.HTMLAttributes<HTMLDivElement> {
  ref?: React.Ref<HTMLDivElement>;
}

const CardContent = React.forwardRef<HTMLDivElement, CardContentProps>(
  ({ className, style, children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={className}
        style={{
          padding: '24px',
          paddingTop: 0,
          ...style,
        }}
        {...props}
      >
        {children}
      </div>
    );
  }
);
CardContent.displayName = 'CardContent';

interface CardFooterProps extends React.HTMLAttributes<HTMLDivElement> {
  ref?: React.Ref<HTMLDivElement>;
}

const CardFooter = React.forwardRef<HTMLDivElement, CardFooterProps>(
  ({ className, style, children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={className}
        style={{
          display: 'flex',
          alignItems: 'center',
          padding: '24px',
          paddingTop: 0,
          ...style,
        }}
        {...props}
      >
        {children}
      </div>
    );
  }
);
CardFooter.displayName = 'CardFooter';

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent };
