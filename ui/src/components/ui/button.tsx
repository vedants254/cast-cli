import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cn } from '@/lib/cn';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'outline' | 'ghost' | 'destructive';
  size?: 'sm' | 'md' | 'icon';
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'default', size = 'md', asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(
          'inline-flex items-center justify-center font-semibold rounded-[8px] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-50 disabled:cursor-not-allowed select-none',
          size === 'sm' && 'text-[0.82rem] px-3 py-1',
          size === 'md' && 'text-[0.88rem] px-4 py-1.5',
          size === 'icon' && 'w-8 h-8 p-0',
          variant === 'default' && 'bg-[var(--accent)] text-white hover:brightness-110',
          variant === 'outline' && 'border border-[var(--border)] text-[var(--text)] bg-transparent hover:bg-[var(--hover-bg)] hover:border-[var(--border-hover)]',
          variant === 'ghost' && 'text-[var(--muted-text)] bg-transparent hover:bg-[var(--hover-bg)] hover:text-[var(--text)]',
          variant === 'destructive' && 'bg-[var(--accent-red)] text-white hover:brightness-110',
          className,
        )}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';
