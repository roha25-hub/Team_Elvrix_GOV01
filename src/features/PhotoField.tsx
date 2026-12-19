import { useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { demo } from "@/hooks/useGrievances";
export function usePhoto() {
  const [src, setSrc] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  function reset() {
    setSrc(undefined);
    setError("");
    if (input.current) input.current.value = "";
  }
  async function select(file?: File) {
    setSrc(undefined);
    setError("");
    if (!file) return;
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      setError("Choose a JPEG, PNG or WebP photo up to 5 MB.");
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
  return { src, busy, error, reset, select, input };
}
export function PhotoField({ photo }: { photo: ReturnType<typeof usePhoto> }) {
  return (
    <div className="photo-field">
      <label>
        <span>
          <Camera size={18} />
          Evidence photo (optional)
        </span>
        <input
          ref={photo.input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={photo.busy}
          aria-describedby="photo-help"
          aria-invalid={!!photo.error}
          onChange={(e) => void photo.select(e.target.files?.[0])}
        />
      </label>
      <p id="photo-help">
        JPEG, PNG or WebP up to 5 MB.{" "}
        {demo
          ? "A resized copy stays in this tab."
          : "A resized copy without location metadata is uploaded."}
      </p>
      {photo.busy && <p role="status">Preparing photo…</p>}
      {photo.error && <p role="alert">{photo.error}</p>}
      {photo.src && <img src={photo.src} alt="Selected evidence preview" />}
      {(photo.src || photo.error) && (
        <button type="button" onClick={photo.reset}>
          <X size={16} />
          Remove photo
        </button>
      )}
    </div>
  );
}
