import { motion, useReducedMotion } from "motion/react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactElement, ReactNode } from "react";
import { Button } from "./ui/button";
export function Panel({
  trigger,
  title,
  description,
  children,
}: {
  trigger: ReactElement;
  title: string;
  description: string;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-slate-950/40 z-10" />
        <Dialog.Content className="panel fixed z-20 right-0 top-0 h-dvh w-full max-w-md bg-white overflow-auto p-7 shadow-xl">
          <motion.div
            initial={reduced ? false : { x: 15 }}
            animate={{ x: 0 }}
            transition={{ duration: 0.18 }}
          >
            <Dialog.Close asChild>
              <Button
                variant="ghost"
                aria-label="Close"
                className="absolute right-4 top-4"
              >
                <X />
              </Button>
            </Dialog.Close>
            <Dialog.Title className="text-2xl font-bold mr-10">
              {title}
            </Dialog.Title>
            <Dialog.Description className="my-3 text-slate-600">
              {description}
            </Dialog.Description>
            {children}
          </motion.div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
