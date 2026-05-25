import * as React from 'react';
import { cn } from '@/lib/cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        'w-full rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--hover-bg)]',
        'px-3 py-1.5 text-[0.85rem] text-[var(--text)] placeholder:text-[var(--muted-text)]',
        'transition-colors focus:outline-none focus:border-[var(--accent)] focus:shadow-[var(--focus)]',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
