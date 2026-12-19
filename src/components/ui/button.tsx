import type { ComponentProps } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/utils/cn";
const variants = cva(
  "ui-button inline-flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors min-h-10 px-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-white hover:bg-blue-700",
        outline: "border border-border bg-white hover:bg-slate-50",
        confirm: "bg-teal-700 text-white hover:bg-teal-800",
        danger: "bg-rose-700 text-white hover:bg-rose-800",
        ghost: "px-2 text-slate-600 hover:bg-slate-100",
      },
    },
    defaultVariants: { variant: "default" },
  },
);
export function Button({
  asChild,
  variant,
  className,
  ...props
}: ComponentProps<"button"> &
  VariantProps<typeof variants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : "button";
  return <Comp className={cn(variants({ variant }), className)} {...props} />;
}
