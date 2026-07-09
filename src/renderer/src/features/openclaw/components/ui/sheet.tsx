/**
 * Sheet Component
 * 基于项目 Drawer 组件封装，保持与原有API兼容
 */
import * as React from 'react';
import { Drawer } from '../../../../components/Drawer';

type SheetSide = 'top' | 'bottom' | 'left' | 'right';

interface SheetProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: React.ReactNode;
}

interface SheetTriggerProps {
  children: React.ReactNode;
  asChild?: boolean;
  onClick?: () => void;
}

interface SheetContentProps extends SheetProps {
  side?: SheetSide;
  className?: string;
  style?: React.CSSProperties;
}

interface SheetHeaderProps {
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

interface SheetFooterProps {
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

interface SheetTitleProps {
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

interface SheetDescriptionProps {
  children?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

interface SheetContextValue {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const SheetContext = React.createContext<SheetContextValue>({
  open: false,
  onOpenChange: () => {},
});

const Sheet = ({ open, onOpenChange, children }: SheetProps) => {
  const [isOpen, setIsOpen] = React.useState(open ?? false);

  React.useEffect(() => {
    if (open !== undefined) {
      setIsOpen(open);
    }
  }, [open]);

  const handleOpenChange = React.useCallback(
    (newOpen: boolean) => {
      setIsOpen(newOpen);
      onOpenChange?.(newOpen);
    },
    [onOpenChange],
  );

  return (
    <SheetContext.Provider
      value={{ open: isOpen, onOpenChange: handleOpenChange }}
    >
      {children}
    </SheetContext.Provider>
  );
};

const SheetTrigger = ({ children, asChild, onClick }: SheetTriggerProps) => {
  const { open, onOpenChange } = React.useContext(SheetContext);

  const handleClick = React.useCallback(() => {
    onOpenChange(!open);
    onClick?.();
  }, [open, onOpenChange, onClick]);

  if (asChild && React.isValidElement(children)) {
    return React.cloneElement(
      children as React.ReactElement<{ onClick?: () => void }>,
      {
        onClick: handleClick,
      },
    );
  }

  return (
    <div onClick={handleClick} style={{ cursor: 'pointer' }}>
      {children}
    </div>
  );
};

const SheetClose = ({ children, asChild, onClick }: SheetTriggerProps) => {
  const { onOpenChange } = React.useContext(SheetContext);

  const handleClick = React.useCallback(() => {
    onOpenChange(false);
    onClick?.();
  }, [onOpenChange, onClick]);

  if (asChild && React.isValidElement(children)) {
    return React.cloneElement(
      children as React.ReactElement<{ onClick?: () => void }>,
      {
        onClick: handleClick,
      },
    );
  }

  return (
    <div onClick={handleClick} style={{ cursor: 'pointer' }}>
      {children}
    </div>
  );
};

const SheetContent = ({
  side = 'right',
  className,
  style,
  children,
}: SheetContentProps) => {
  const { open, onOpenChange } = React.useContext(SheetContext);

  const placementMap: Record<SheetSide, 'left' | 'right' | 'top' | 'bottom'> = {
    top: 'top',
    bottom: 'bottom',
    left: 'left',
    right: 'right',
  };

  const handleClose = React.useCallback(() => {
    onOpenChange(false);
  }, [onOpenChange]);

  return (
    <Drawer
      open={open}
      placement={placementMap[side]}
      onClose={handleClose}
      className={className}
      width={600}
      style={{
        width: '100%',
        ...style,
      }}
    >
      {children}
    </Drawer>
  );
};

const SheetHeader = ({ children, className, style }: SheetHeaderProps) => {
  return (
    <div
      className={className}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        textAlign: 'left',
        ...style,
      }}
    >
      {children}
    </div>
  );
};

const SheetFooter = ({ children, className, style }: SheetFooterProps) => {
  return (
    <div
      className={className}
      style={{
        display: 'flex',
        flexDirection: 'column-reverse',
        justifyContent: 'flex-end',
        gap: '8px',
        ...style,
      }}
    >
      {children}
    </div>
  );
};

const SheetTitle = ({ children, className, style }: SheetTitleProps) => {
  return (
    <div
      className={className}
      style={{
        fontSize: '18px',
        fontWeight: 600,
        color: 'rgba(0, 0, 0, 0.88)',
        ...style,
      }}
    >
      {children}
    </div>
  );
};

const SheetDescription = ({
  children,
  className,
  style,
}: SheetDescriptionProps) => {
  return (
    <div
      className={className}
      style={{
        fontSize: '14px',
        color: 'rgba(0, 0, 0, 0.45)',
        ...style,
      }}
    >
      {children}
    </div>
  );
};

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
};
