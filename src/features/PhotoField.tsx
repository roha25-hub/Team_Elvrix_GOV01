import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Camera, ImagePlus, X } from "lucide-react";
import { demo } from "@/hooks/useGrievances";
/** `maxMB`: largest original file accepted (it is resized before upload anyway). */
export function usePhoto(maxMB = 5) {
  const [src, setSrc] = useState<string>();
  /** The original file, with its camera time/GPS intact (used by AI Snap). */
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  function reset() {
    setSrc(undefined);
    setFile(undefined);
    setError("");
    if (input.current) input.current.value = "";
  }
  async function select(file?: File) {
    setSrc(undefined);
    setFile(undefined);
    setError("");
    if (!file) return;
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > maxMB * 1024 * 1024
    ) {
      setError(`Choose a JPEG, PNG or WebP photo up to ${maxMB} MB.`);
      return;
    }
    setBusy(true);
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error();
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        setSrc(canvas.toDataURL("image/jpeg", 0.82));
        setFile(file);
      } finally {
        bitmap.close();
      }
    } catch {
      setError(
        "This image could not be read. Choose another photo or remove it.",
      );
    } finally {
      setBusy(false);
    }
  }
  return { src, file, busy, error, reset, select, input };
}
/** Phones open their own camera app; laptops/desktops use the webcam in a small window. */
const touchDevice = () =>
  window.matchMedia?.("(pointer: coarse)").matches ?? false;

export function PhotoField({
  photo,
  title = "Evidence photo (optional)",
  help,
}: {
  photo: ReturnType<typeof usePhoto>;
  title?: string;
  help?: string;
}) {
  const [webcam, setWebcam] = useState(false);
  function pick(live: boolean) {
    const input = photo.input.current;
    if (!input) return;
    if (live && !touchDevice() && "mediaDevices" in navigator) {
      setWebcam(true);
      return;
    }
    if (live) input.setAttribute("capture", "environment");
    else input.removeAttribute("capture");
    input.click();
  }
  return (
    <div className="photo-field">
      <p className="photo-title">
        <Camera size={18} aria-hidden /> {title}
      </p>
      <div className="photo-actions">
        <button
          type="button"
          className="photo-live"
          disabled={photo.busy}
          onClick={() => pick(true)}
        >
          <Camera size={18} aria-hidden /> Take photo
        </button>
        <button type="button" disabled={photo.busy} onClick={() => pick(false)}>
          <ImagePlus size={18} aria-hidden /> Choose from gallery
        </button>
      </div>
      {/* The real file input stays in the page (buttons open it) but is not shown. */}
      <input
        ref={photo.input}
        className="sr-only"
        tabIndex={-1}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label="Evidence photo"
        disabled={photo.busy}
        aria-describedby="photo-help"
        aria-invalid={!!photo.error}
        onChange={(e) => void photo.select(e.target.files?.[0])}
      />
      <p id="photo-help">
        {help ?? (
          <>
            A live photo taken at the spot is checked fastest. JPEG, PNG or WebP
            up to 5 MB.{" "}
            {demo
              ? "A resized copy stays in this tab."
              : "A resized copy without location metadata is uploaded."}
          </>
        )}
      </p>
      {photo.busy && <p role="status">Preparing photo…</p>}
      {photo.error && <p role="alert">{photo.error}</p>}
      {photo.src && <img src={photo.src} alt="Selected evidence preview" />}
      {(photo.src || photo.error) && (
        <button type="button" className="photo-remove" onClick={photo.reset}>
          <X size={16} />
          Remove photo
        </button>
      )}
      {webcam && (
        <WebcamDialog
          close={() => setWebcam(false)}
          capture={(file) => {
            setWebcam(false);
            void photo.select(file);
          }}
          gallery={() => {
            setWebcam(false);
            pick(false);
          }}
        />
      )}
    </div>
  );
}

function WebcamDialog({
  close,
  capture,
  gallery,
}: {
  close: () => void;
  capture: (file: File) => void;
  gallery: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [stream, setStream] = useState<MediaStream>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active: MediaStream | undefined;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode: "environment", width: { ideal: 1280 } },
        audio: false,
      })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        active = s;
        setStream(s);
        if (video.current) video.current.srcObject = s;
      })
      .catch(() =>
        setError(
          "Camera not available. Allow camera access in your browser, or choose a photo from your gallery.",
        ),
      );
    return () => {
      cancelled = true;
      active?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  function snap() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext("2d")?.drawImage(v, 0, 0);
    canvas.toBlob(
      (blob) =>
        blob &&
        capture(new File([blob], "camera-photo.jpg", { type: "image/jpeg" })),
      "image/jpeg",
      0.9,
    );
  }
  return (
    <Dialog.Root open onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-slate-950/60" />
        <Dialog.Content className="webcam-dialog">
          <Dialog.Title>Take photo</Dialog.Title>
          <Dialog.Description>
            Point the camera at the problem and press Capture.
          </Dialog.Description>
          {error ? (
            <p role="alert" className="webcam-error">
              {error}
            </p>
          ) : (
            <video
              ref={video}
              autoPlay
              playsInline
              muted
              aria-label="Camera preview"
            />
          )}
          <div className="webcam-buttons">
            <button type="button" onClick={close}>
              Cancel
            </button>
            {error ? (
              <button type="button" className="photo-live" onClick={gallery}>
                <ImagePlus size={18} aria-hidden /> Choose from gallery
              </button>
            ) : (
              <button
                type="button"
                className="photo-live"
                disabled={!stream}
                onClick={snap}
              >
                <Camera size={18} aria-hidden />{" "}
                {stream ? "Capture" : "Starting camera…"}
              </button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
