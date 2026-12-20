import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { categories, categoryHelp } from "@/utils/categories";
import { LocationField } from "@/features/LocationField";
import { PhotoField, usePhoto } from "@/features/PhotoField";
import { AgentWorking } from "@/features/AgentWorking";
import { SnapReport, useDevicePosition } from "@/features/SnapReport";
import { usePhotoCheck } from "@/features/usePhotoCheck";
import { Entrance } from "@/components/Feedback";
import {
  ClipboardCheck,
  MapPin,
  Camera,
  ArrowLeft,
  ArrowRight,
  Bot,
  Sparkles,
  PencilLine,
  ShieldCheck,
  ShieldX,
  Loader2,
} from "lucide-react";
import { demo, useCitizenAction } from "@/hooks/useGrievances";

import type { Grievance } from "@/types/grievance";
export function Report() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const action = useCitizenAction();
  const photo = usePhoto();
  const check = usePhotoCheck(photo);
  const near = useDevicePosition().coords;
  const [locating, setLocating] = useState(false);
  const blocked =
    locating ||
    photo.busy ||
    !!photo.error ||
    check.status === "checking" ||
    check.status === "blocked" ||
    action.isPending;
  const [error, setError] = useState("");
  const [category, setCategory] = useState(params.get("category") || "");
  // AI Snap needs the live agent, so the demo (mock data) build keeps the form only.
  const [mode, setMode] = useState<"snap" | "form">(
    demo || params.get("mode") === "form" || params.get("category")
      ? "form"
      : "snap",
  );
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (blocked) return;
    setError("");
    action.reset();
    const fields = new FormData(e.currentTarget);
    const title = String(fields.get("title")).trim(),
      location = String(fields.get("location")).trim(),
      description = String(fields.get("description")).trim(),
      category = fields.get("category") as Grievance["category"];
    if (!title || !location || !description || !category) {
      setError(
        "Enter a category, title, location and description. Blank spaces alone aren’t enough.",
      );
      return;
    }
    action.mutate(
      {
        type: "report",
        input: {
          title,
          location,
          description,
          category,
          // The server only accepts a photo that passed the authenticity gate.
          ...(check.status === "ok"
            ? { photo: check.result.photo, snapToken: check.result.token }
            : { photo: photo.src }),
          ...(near ? { nearLat: near[0], nearLng: near[1] } : {}),
        },
      },
      {
        onSuccess: ({ id }) =>
          navigate("/citizen?created=" + id, { replace: true }),
      },
    );
  }
  return (
    <Entrance>
      <section className="report">
        <div className="report-intro">
          <Link to="/citizen">
            <ArrowLeft size={16} />
            My grievances
          </Link>
          <h1>Report an Issue</h1>
          <p>
            Describe the problem and its exact location so the right department
            can investigate.
          </p>
          <div className="report-guide">
            <h2>What to include</h2>
            <div>
              <MapPin />
              <span>
                <strong>A precise location</strong>Include a nearby landmark or
                use your device’s coordinates.
              </span>
            </div>
            <div>
              <Camera />
              <span>
                <strong>Observable details</strong>Tell us when the issue
                started and what’s affected. Avoid personal details.
              </span>
            </div>
            {!demo && (
              <div>
                <Bot />
                <span>
                  <strong>What the agent does</strong>Classifies the issue,
                  checks for duplicate reports nearby and routes it to the
                  responsible department. This takes a few seconds.
                </span>
              </div>
            )}
            <div>
              <ClipboardCheck />
              <span>
                <strong>After you report</strong>Use your new reference to
                follow progress in My grievances.
              </span>
            </div>
          </div>
          <p>
            {demo
              ? "Demo reports stay in this browser tab until you close it. No department receives them. Use sample information only."
              : "Your report is sent to the department responsible for the location. Phone numbers and other personal details in the description are removed before any automated analysis."}
          </p>
        </div>
        <div className="report-main">
          {!demo && (
            <div
              className="report-mode"
              role="group"
              aria-label="How do you want to report?"
            >
              <button
                type="button"
                aria-pressed={mode === "snap"}
                onClick={() => setMode("snap")}
              >
                <Sparkles size={18} aria-hidden /> AI Snap
              </button>
              <button
                type="button"
                aria-pressed={mode === "form"}
                onClick={() => setMode("form")}
              >
                <PencilLine size={18} aria-hidden /> Fill the form
              </button>
            </div>
          )}
          {mode === "snap" ? (
            <SnapReport />
          ) : (
            <form
              onSubmit={submit}
              className="card"
              onInput={() => setError("")}
            >
              <div className="form-head">
                <h2>Issue details</h2>
                <p>All fields are required unless marked optional.</p>
              </div>
              <label>
                Category
                <select
                  required
                  name="category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  aria-describedby="category-help"
                >
                  <option value="">Choose a category</option>
                  {Object.entries(categories).map(([key, [label]]) => (
                    <option value={key} key={key}>
                      {label}
                    </option>
                  ))}
                </select>
                <small id="category-help">
                  {category in categoryHelp
                    ? categoryHelp[category as keyof typeof categoryHelp]
                    : "Not sure? Choose the closest one; the agent checks it and routes the report to the right department."}
                </small>
              </label>
              <label>
                Issue title
                <input
                  required
                  name="title"
                  maxLength={100}
                  placeholder="Broken streetlight"
                  pattern=".*\S.*"
                  title="Enter an issue title"
                />
              </label>
              <LocationField onBusy={setLocating} />
              <label>
                Description
                <small>English, हिंदी or मराठी are all fine.</small>
                <textarea
                  required
                  name="description"
                  maxLength={1500}
                  rows={4}
                  onInput={(e) =>
                    e.currentTarget.setCustomValidity(
                      e.currentTarget.value && !e.currentTarget.value.trim()
                        ? "Describe the issue using more than spaces."
                        : "",
                    )
                  }
                  placeholder="What happened, and when did you notice it?"
                />
              </label>
              <PhotoField photo={photo} />
              {check.status === "checking" && (
                <p className="photo-gate checking" role="status">
                  <Loader2 size={16} className="spin" aria-hidden /> Checking
                  the photo: AI-generated, edited, cropped or tiny images can't
                  be used…
                </p>
              )}
              {check.status === "ok" && (
                <p className="photo-gate ok" role="status">
                  <ShieldCheck size={16} aria-hidden /> Photo passed the
                  authenticity check
                </p>
              )}
              {check.status === "blocked" && (
                <p className="photo-gate blocked" role="alert">
                  <ShieldX size={16} aria-hidden /> {check.message} No report
                  will be created with this photo.
                </p>
              )}
              {action.error && <p role="alert">{action.error.message}</p>}
              {error && (
                <p role="alert" className="text-red-700">
                  {error}
                </p>
              )}
              {action.isPending && !demo && (
                <AgentWorking photo={!!photo.src} />
              )}
              <button disabled={blocked} className="action">
                {action.isPending
                  ? "Submitting…"
                  : demo
                    ? "Create demo report"
                    : "Submit report"}{" "}
                <ArrowRight size={18} />
              </button>
            </form>
          )}
        </div>
      </section>
    </Entrance>
  );
}
