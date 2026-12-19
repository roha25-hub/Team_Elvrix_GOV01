import { Link } from "react-router";
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Camera,
  ClipboardCheck,
  FilePenLine,
  GitBranch,
  Landmark,
  Lightbulb,
  Plus,
  Search,
  Workflow,
  Droplets,
  Construction,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import metro from "@/assets/metro.webp";
const steps = [
  [
    FilePenLine,
    "Report an issue",
    "Describe what happened and where. Keep your case ID to track progress.",
  ],
  [
    GitBranch,
    "Confirm ownership",
    "AI agents suggest a department. Its officers confirm who owns the work.",
  ],
  [
    Camera,
    "Verify the repair",
    "Agents flag missing evidence so reviewers can compare the repair with your report.",
  ],
  [
    ClipboardCheck,
    "Approve closure",
    "An authorized official reviews the evidence. A dispute can reopen the case.",
  ],
] as const;
export function Home() {
  const reduced = useReducedMotion();
  return (
    <>
      <section className="cover">
        <div className="city">
          <img fetchPriority="high" alt="" src={metro} />
          {(
            [
              ["light", "Street lighting", Lightbulb],
              ["water", "Water supply", Droplets],
              ["road", "Road damage", Construction],
            ] as const
          ).map(([key, label, Icon]) => (
            <Link
              key={key}
              to={"/report?category=" + key}
              aria-label={"Report " + label.toLowerCase()}
              className={"pin pin-" + key}
            >
              <Icon size={20} />
              <span>{label}</span>
            </Link>
          ))}
        </div>
        <div className="wrap intro">
          <p className="kicker">
            <Workflow size={17} /> Agentic civic intelligence
          </p>
          <h1>
            Every grievance
            <br /> deserves a<br /> <em>verified resolution.</em>
          </h1>
          <p className="lead">
            Track civic issues across departments and review the evidence before
            closure.
          </p>
          <div className="actions">
            <Link className="action" to="/report">
              <Plus size={20} />
              Report an Issue
            </Link>
            <Link className="action secondary" to="/citizen">
              <Search size={18} />
              Track My Grievance
            </Link>
          </div>
        </div>
      </section>
      <section className="wrap process" id="workflow" tabIndex={-1}>
        <p className="kicker">How it works</p>
        <h2>From report to resolution.</h2>
        <ol>
          {steps.map(([Icon, title, description], index) => (
            <motion.li
              key={title}
              initial={reduced ? false : { opacity: 0.35, y: 10 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.32, delay: index * 0.055 }}
            >
              <div className="step">
                <Icon size={23} />
                <span>0{index + 1}</span>
              </div>
              <h3>{title}</h3>
              <p>{description}</p>
            </motion.li>
          ))}
        </ol>
      </section>
      <section className="proof">
        <div className="wrap">
          <div>
            <p className="kicker">
              <BadgeCheck size={18} />
              Evidence review
            </p>
            <h2>What counts as proof?</h2>
            <p>
              A repair photo alone may miss the problem. Reviewers check the
              location, the work completed and any tasks still open before an
              official signs off.
            </p>
            <Link to="/citizen">
              Review my cases <ArrowRight size={17} />
            </Link>
          </div>
          <div className="example">
            <small>Example · Street lighting</small>
            <h3>Six streetlights repaired</h3>
            <dl>
              <dt>Submitted</dt>
              <dd>Repair log and dated photos</dd>
              <dt>Verified</dt>
              <dd>Night inspection confirms all six lights work.</dd>
              <dt>Next step</dt>
              <dd>Awaiting an officer’s approval</dd>
            </dl>
          </div>
        </div>
      </section>
      <section className="wrap staff-links">
        <h2>Authorized workspaces</h2>
        <Link to="/officer">
          <Landmark />
          Officer Workspace
          <ArrowUpRight />
        </Link>
        <Link to="/agents">
          <Workflow />
          Agent Command Center
          <ArrowUpRight />
        </Link>
      </section>
    </>
  );
}
