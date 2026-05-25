import * as React from 'react';
import { cn } from '@/lib/cn';

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'accent' | 'success' | 'destructive';
}

export function Badge({ className, variant = 'default', ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-[0.62rem] font-semibold',
        variant === 'default' && 'bg-[var(--hover-bg)] text-[var(--muted-text)]',
        variant === 'accent' && 'bg-[var(--accent-weak)] text-[var(--accent)]',
        variant === 'success' && 'bg-[rgba(5,150,105,0.1)] text-[var(--accent-green)]',
        variant === 'destructive' && 'bg-[rgba(220,38,38,0.1)] text-[var(--accent-red)]',
        className,
      )}
      {...props}
    />
  );
}
