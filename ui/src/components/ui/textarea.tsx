import * as React from 'react';
import { cn } from '@/lib/cn';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        'w-full rounded-[var(--radius-md)] border border-[var(--border)] bg-[var(--hover-bg)]',
        'px-3 py-2 text-[0.85rem] text-[var(--text)] placeholder:text-[var(--muted-text)]',
        'resize-none transition-colors focus:outline-none focus:border-[var(--accent)] focus:shadow-[var(--focus)]',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        className,
      )}
      {...props}
    />
  ),
);
Textarea.displayName = 'Textarea';
