import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  FileText,
  ImageUp,
  MapPin,
  ScanEye,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { PhotoField, usePhoto } from "@/features/PhotoField";
import { AgentWorking } from "@/features/AgentWorking";
import { useDevicePosition } from "@/features/SnapReport";
import { resolveWithPhoto, type ResolveResult } from "@/services/http";
import "@/styles/realworld.css";

const STEPS = [
  [
    "Checking the photo is real (not AI or edited)",
    "file data + Gemini forensics",
    ShieldCheck,
  ],
  ["Comparing it with the complaint photo", "Gemini vision", ScanEye],
  ["Checking where and when it was taken", "phone GPS + camera data", MapPin],
  ["Writing the resolution report", "CivicResolve agent", FileText],
  [
    "Submitting it for approval",
    "evidence check + approving official",
    ImageUp,
  ],
] as const;

/**
 * Officer "Snap the fix": one photo of the finished repair. The agent checks the photo,
 * compares it with the complaint, writes the report and submits it. No typing.
 */
export function ResolveSnap({ caseId }: { caseId: string }) {
  const photo = usePhoto(15);
  const device = useDevicePosition();
  const deviceRef = useRef(device.coords);
  deviceRef.current = device.coords;
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<ResolveResult>();

  useEffect(() => {
    const file = photo.file;
    const resized = photo.src;
    if (!file || !resized) return;
    let cancelled = false;
    setError("");
    setBusy(true);
    (async () => {
      try {
        await device.ready();
        const body =
          file.size <= 5 * 1024 * 1024
            ? file
            : await (await fetch(resized)).blob();
        const result = await resolveWithPhoto(caseId, body, deviceRef.current);
        if (cancelled) return;
        setDone(result);
        await client.invalidateQueries({ queryKey: ["grievances"] });
      } catch (e) {
        if (!cancelled) {
          setError(
            e instanceof Error ? e.message : "The photo could not be used.",
          );
          photo.reset();
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo.file, photo.src]);

  if (done)
    return (
      <div className="resolve-snap done" role="status">
        <strong>
          <CheckCircle2 size={18} aria-hidden /> Resolution submitted by the
          agent
        </strong>
        <p>{done.report}</p>
        <small>
          The agent's evidence check runs next; an approving official makes the
          final decision.
        </small>
      </div>
    );
  return (
    <div className="resolve-snap">
      <strong className="resolve-snap-title">
        <Sparkles size={18} aria-hidden /> Snap the fix
      </strong>
      <p>
        Work finished? Take one photo of the repaired spot. The agent checks it
        is real, compares it with the complaint, writes the report and submits
        it for approval. No typing needed.
      </p>
      {!busy && (
        <PhotoField
          photo={photo}
          title="Photo of the completed repair"
          help="Stand where the complaint photo was taken. Fake, edited or unclear photos are refused."
        />
      )}
      {busy && (
        <AgentWorking
          title="The agent is preparing your resolution…"
          steps={STEPS}
        />
      )}
      {error && (
        <p className="photo-gate blocked" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
