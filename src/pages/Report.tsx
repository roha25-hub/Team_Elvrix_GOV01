import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { categories, categoryHelp } from "@/utils/categories";
import { LocationField } from "@/features/LocationField";
import { PhotoField, usePhoto } from "@/features/PhotoField";
import { Entrance } from "@/components/Feedback";
import {
  ClipboardCheck,
  MapPin,
  Camera,
  ArrowLeft,
  ArrowRight,
  Bot,
} from "lucide-react";
import { demo, useCitizenAction } from "@/hooks/useGrievances";

import type { Grievance } from "@/types/grievance";
export function Report() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const action = useCitizenAction();
  const photo = usePhoto();
  const [locating, setLocating] = useState(false);
  const blocked = locating || photo.busy || !!photo.error || action.isPending;
  const [error, setError] = useState("");
  const [category, setCategory] = useState(params.get("category") || "");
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
        input: { title, location, description, category, photo: photo.src },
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
          {action.error && <p role="alert">{action.error.message}</p>}
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          {action.isPending && !demo && (
            <p role="status">
              The agent is analysing your report and choosing the right
              department…
            </p>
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
      </section>
    </Entrance>
  );
}
