"use client";

import { Slot } from "@radix-ui/react-slot";
import * as Dialog from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps, ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useAppOptional } from "./context";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        default: "btn",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        outline: "border border-[var(--ctrl-line)] bg-[var(--ctrl)] text-foreground hover:bg-[var(--hover-fill)]",
        ghost: "hover:bg-[var(--hover-fill)]",
        destructive: "btn red",
      },
      size: {
        default: "h-11 px-4",
        lg: "h-12 px-5 text-base",
        sm: "min-h-11 px-3",
        icon: "size-11",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ComponentProps<"button"> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const app = useAppOptional();
  const Comp = asChild ? Slot : "button";
  const original = variant == null || variant === "default" || variant === "destructive";
  const classes = original ? cn(variant === "destructive" ? "btn red" : "btn", className) : cn(buttonVariants({ variant, size }), className);
  return <Comp className={classes} {...props} disabled={Boolean(props.disabled) || Boolean(app?.busy)} />;
}

export function Input(props: ComponentProps<"input">) {
  return (
    <input
      {...props}
      className={cn(
        "h-11 w-full rounded-xl border border-[var(--line-ctrl)] bg-[var(--input-bg)] px-3 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
        props.className,
      )}
    />
  );
}

export function TextArea(props: ComponentProps<"textarea">) {
  return (
    <textarea
      {...props}
      className={cn(
        "min-h-24 w-full rounded-xl border border-[var(--line-ctrl)] bg-[var(--input-bg)] px-3 py-2 text-base text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
        props.className,
      )}
    />
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-semibold">{label}</span>
      {children}
    </label>
  );
}

export function Modal({
  open,
  title,
  children,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content className="modal-sheet">
          <div className="grab" aria-hidden />
          <div className="flex items-start justify-between gap-3">
            <Dialog.Title className="text-[17px] font-semibold">{title}</Dialog.Title>
            <Dialog.Close className="xbtn" aria-label="닫기" type="button">
              <X className="size-5" />
            </Dialog.Close>
          </div>
          <div className="mt-3 text-sm leading-6">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
