import { useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Expand, X, ZoomIn, ZoomOut } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { SamplePhoto } from "@/features/SamplePhoto";
type Source =
  { src: string; sample?: never } | { sample: boolean; src?: never };
export function EvidenceViewer({ alt, src, sample }: Source & { alt: string }) {
  const [zoom, setZoom] = useState(false);
  const reduced = useReducedMotion();
  const image =
    src !== undefined ? (
      <img src={src} alt={alt} />
    ) : (
      <SamplePhoto after={sample} />
    );
  return (
    <Dialog.Root onOpenChange={() => setZoom(false)}>
      <Dialog.Trigger
        type="button"
        className="evidence-thumb"
        aria-label={"Enlarge " + alt}
      >
        {image}
        <span>
          <Expand size={16} />
        </span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="viewer-shade" />
        <Dialog.Content className="viewer" aria-describedby={undefined}>
          <Dialog.Title>
            {alt}
            {sample !== undefined ? " · Generated demo" : ""}
          </Dialog.Title>
          <button
            type="button"
            aria-label={zoom ? "Zoom out" : "Zoom in"}
            onClick={() => setZoom(!zoom)}
          >
            {zoom ? <ZoomOut /> : <ZoomIn />}
          </button>
          <Dialog.Close aria-label="Close image">
            <X />
          </Dialog.Close>
          <div
            className="viewer-frame"
            tabIndex={0}
            aria-label="Evidence image"
            role="region"
          >
            <motion.div
              initial={false}
              animate={{ width: zoom ? "200%" : "100%" }}
              transition={{ duration: reduced ? 0 : 0.18 }}
              data-zoom={zoom}
            >
              {image}
            </motion.div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
