import React from 'react';
import { Slot } from '@radix-ui/react-slot';
import * as Dialog from '@radix-ui/react-dialog';
import { cva, type VariantProps } from 'class-variance-authority';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { X } from 'lucide-react';
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));
// Owned shadcn-style primitives: Radix behavior, local visual tokens.
const button = cva('button', {
  variants: {
    variant: { primary: 'button-primary', secondary: 'button-secondary', ghost: 'button-ghost' },
    size: { default: '', small: 'button-small', icon: 'button-icon' },
  },
  defaultVariants: { variant: 'secondary', size: 'default' },
});
export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<'button'> & VariantProps<typeof button> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'button';
  return <Comp className={cn(button({ variant, size }), className)} {...props} />;
}
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog">
          <Dialog.Title className="dialog-title">{title}</Dialog.Title>
          <Dialog.Description className="dialog-description">{description}</Dialog.Description>
          {children}
          <Dialog.Close asChild>
            <Button variant="ghost" size="icon" className="dialog-close" aria-label="Close dialog">
              <X size={18} />
            </Button>
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Mark({ small = false }: { small?: boolean }) {
  return (
    <svg
      className={small ? 'brand-mark small' : 'brand-mark'}
      width="34"
      height="34"
      viewBox="0 0 34 34"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M17 2 29.99 9.5V24.5L17 32 4.01 24.5V9.5L17 2Z"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path d="m17 2 7 10-7 5-7-5 7-10Z" fill="currentColor" opacity=".9" />
      <path d="m29.99 9.5-6 2.5-7 5 4.5 8.5 8.5-1V9.5Z" fill="currentColor" opacity=".55" />
      <path d="m4.01 24.5 8.49 1L17 17l-7-5-5.99-2.5v15Z" fill="currentColor" opacity=".35" />
      <path d="m12.5 25.5 4.5-8.5 4.5 8.5L17 32l-4.5-6.5Z" fill="var(--cyan)" />
    </svg>
  );
}
/** Correct singular/plural for visible counts, e.g. "1 import". */
export function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}
/** Heading whose level shifts down when the inspector is embedded in a page with its own h1. */
export function Heading({
  level,
  ref,
  ...props
}: React.HTMLAttributes<HTMLHeadingElement> & {
  level: number;
  ref?: React.Ref<HTMLHeadingElement>;
}) {
  const Tag = `h${Math.min(Math.max(level, 1), 6)}` as 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6';
  return <Tag ref={ref} {...props} />;
}
