import { motion, useReducedMotion } from "motion/react";
import type { ReactNode } from "react";
export function LoadingRows({ label }: { label: string }) {
  return (
    <div role="status" className="loading-rows">
      <span>{label}</span>
      {[0, 1, 2].map((index) => (
        <div key={index} aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      ))}
    </div>
  );
}
export function Reveal({
  children,
  index = 0,
}: {
  children: ReactNode;
  index?: number;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.li
      initial={reduced ? false : { y: 6, opacity: 0.86 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.19, delay: Math.min(index, 5) * 0.028 }}
    >
      {children}
    </motion.li>
  );
}
export function Entrance({ children }: { children: ReactNode }) {
  const reduced = useReducedMotion();
  return (
    <motion.div
      initial={reduced ? false : { y: 5 }}
      animate={{ y: 0 }}
      transition={{ duration: 0.18 }}
    >
      {children}
    </motion.div>
  );
}
