import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import {
  ArrowRight,
  Camera,
  Clock,
  FileText,
  MapPin,
  RotateCcw,
  ScanEye,
  Sparkles,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { PhotoField, usePhoto } from "@/features/PhotoField";
import { AgentWorking } from "@/features/AgentWorking";
import { categories } from "@/utils/categories";
import { useCitizenAction } from "@/hooks/useGrievances";
import { analyseSnap, type SnapDraft } from "@/services/http";
import type { Grievance } from "@/types/grievance";

const READING = [
  [
    "Checking the photo is real (not AI or edited)",
    "file data + Gemini forensics",
    ShieldCheck,
  ],
  ["Reading the photo's time and location", "camera data", Clock],
  ["Placing it on the map", "OpenStreetMap", MapPin],
  ["Understanding the problem in the photo", "Gemini vision", ScanEye],
  ["Drafting your report", "CivicResolve agent", FileText],
] as const;

/** The citizen's position now: used only when the photo itself has no GPS. */
export function useDevicePosition() {
  const [coords, setCoords] = useState<[number, number]>();
  const done = useRef(false);
  const waiters = useRef<(() => void)[]>([]);
  useEffect(() => {
    const finish = () => {
      done.current = true;
      waiters.current.splice(0).forEach((w) => w());
    };
    if (!navigator.geolocation) return finish();
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => {
        setCoords([c.latitude, c.longitude]);
        finish();
      },
      finish,
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }, []);
  /** Resolves once the position is known or has failed (max ~10 s). */
  const ready = () =>
    done.current
      ? Promise.resolve()
      : new Promise<void>((r) => waiters.current.push(r));
  return { coords, ready };
}

function when(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function SnapReport() {
  const navigate = useNavigate();
  const photo = usePhoto(15);
  const action = useCitizenAction();
  const device = useDevicePosition();
  const deviceRef = useRef(device.coords);
  deviceRef.current = device.coords;
  const [draft, setDraft] = useState<SnapDraft>();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [location, setLocation] = useState("");
  const [category, setCategory] = useState("");

  // A new photo: read it straight away (one tap, no typing).
  useEffect(() => {
    const file = photo.file;
    const resized = photo.src;
    if (!file || !resized) return;
    let cancelled = false;
    setDraft(undefined);
    setError("");
    setReading(true);
    (async () => {
      try {
        await device.ready();
        // Send the original (camera data intact) when it fits; else the resized copy.
        const body =
          file.size <= 5 * 1024 * 1024
            ? file
            : await (await fetch(resized)).blob();
        const result = await analyseSnap(body, deviceRef.current);
        if (cancelled) return;
        setDraft(result);
        setLocation(result.location);
        setCategory(result.category);
      } catch (e) {
        if (!cancelled)
          setError(
            e instanceof Error ? e.message : "Could not read the photo.",
          );
      } finally {
        if (!cancelled) setReading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photo.file, photo.src]);

  function restart() {
    photo.reset();
    setDraft(undefined);
    setError("");
    action.reset();
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!draft || action.isPending) return;
    const fields = new FormData(e.currentTarget);
    const title = String(fields.get("title")).trim();
    const description = String(fields.get("description")).trim();
    const place = location.trim();
    if (!title || !description || !place || !category) {
      setError(
        "Fill in the title, location and description before submitting.",
      );
      return;
    }
    // Typed a different place? Then the photo's coordinates no longer apply.
    const sameSpot = place === draft.location && draft.lat !== null;
    action.mutate(
      {
        type: "report",
        input: {
          title,
          description,
          location: place,
          category: category as Grievance["category"],
          photo: draft.photo,
          snapToken: draft.token,
          ...(sameSpot ? { lat: draft.lat!, lng: draft.lng! } : {}),
        },
      },
      {
        onSuccess: ({ id }) =>
          navigate("/citizen?created=" + id, { replace: true }),
      },
    );
  }

  return (
    <form className="card snap" onSubmit={submit} onInput={() => setError("")}>
      <div className="form-head">
        <h2>
          <Sparkles size={20} aria-hidden /> AI Snap
        </h2>
        <p>
          Take one photo of the problem. The agent reads it and fills in the
          report for you. You check it, then submit.
        </p>
      </div>

      {!draft && (
        <PhotoField
          photo={photo}
          title="Photo of the problem"
          help="Take it at the spot if you can: the agent uses the photo's own time and GPS. JPEG, PNG or WebP."
        />
      )}

      {reading && (
        <AgentWorking
          title="The agent is reading your photo…"
          steps={READING}
        />
      )}

      {error && (
        <div className="snap-error" role="alert">
          <p>{error}</p>
          <button type="button" onClick={restart}>
            <RotateCcw size={16} aria-hidden /> Try another photo
          </button>
        </div>
      )}

      {draft && (
        <>
          <div className="snap-preview">
            <img src={draft.photo} alt="Your photo" />
            <ul
              className="snap-facts"
              aria-label="What the agent read from your photo"
            >
              <li>
                <Clock size={16} aria-hidden />
                {draft.takenAt
                  ? `Photo taken ${when(draft.takenAt)} (camera data)`
                  : "No camera time in this photo"}
              </li>
              <li>
                <MapPin size={16} aria-hidden />
                {draft.locationSource === "photo"
                  ? "Location from the photo's GPS"
                  : draft.locationSource === "device"
                    ? "Location from your phone"
                    : "No location found: type it below"}
              </li>
              <li>
                <ScanEye size={16} aria-hidden />
                Agent sees: {draft.photoShows}
              </li>
            </ul>
          </div>
          {draft.warnings.map((w) => (
            <p key={w} className="snap-warning" role="note">
              <TriangleAlert size={16} aria-hidden /> {w}
            </p>
          ))}
          <p className="snap-check">
            Here's what the agent understood. Change anything that's wrong.
          </p>
          <label>
            Category
            <select
              required
              name="category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {Object.entries(categories).map(([key, [label]]) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Issue title
            <input
              required
              name="title"
              maxLength={100}
              defaultValue={draft.title}
            />
          </label>
          <label>
            Location
            <input
              required
              name="location"
              maxLength={120}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Street, landmark, area, city"
            />
          </label>
          <label>
            Description
            <textarea
              required
              name="description"
              maxLength={1500}
              rows={3}
              defaultValue={draft.description}
            />
          </label>
          {action.error && <p role="alert">{action.error.message}</p>}
          {action.isPending && <AgentWorking photo />}
          <div className="snap-buttons">
            <button type="button" onClick={restart} disabled={action.isPending}>
              <Camera size={16} aria-hidden /> Retake
            </button>
            <button className="action" disabled={action.isPending}>
              {action.isPending ? "Submitting…" : "Submit report"}{" "}
              <ArrowRight size={18} />
            </button>
          </div>
        </>
      )}
    </form>
  );
}
