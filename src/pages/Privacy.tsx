import { useEffect } from "react";
import { Link } from "react-router";
import "@/styles/realworld.css";

/** Plain-language privacy notice (Digital Personal Data Protection Act, 2023). */
export default function Privacy() {
  useEffect(() => {
    document.title = "Privacy notice | CivicResolve";
  }, []);
  return (
    <section className="rw-page" style={{ maxWidth: 760 }}>
      <div>
        <p className="kicker">Privacy</p>
        <h1>Privacy notice</h1>
        <p className="rw-lead">
          How CivicResolve uses your personal data, in plain language, as
          required by the Digital Personal Data Protection Act, 2023.
        </p>
      </div>
      <div className="rw-card rw-prose">
        <h2>What we collect and why</h2>
        <ul>
          <li>
            <strong>Name and mobile number</strong>: to create your account,
            send one-time sign-in codes and tell you when your case changes.
          </li>
          <li>
            <strong>Aadhaar number</strong>: only to make sure one person has
            one account. We never store the full number: we keep the last 4
            digits and a one-way fingerprint that cannot be turned back into the
            number.
          </li>
          <li>
            <strong>Your reports</strong>: description, location and optional
            photo, so the right department can fix the problem and others can
            see it is being handled.
          </li>
        </ul>
        <h2>Who sees it</h2>
        <ul>
          <li>
            Officials of the department handling your case, and approving
            officials.
          </li>
          <li>
            Your name and phone number are never shown on a case. Before any
            automated analysis, phone numbers, e-mail addresses and ID numbers
            are removed from your description.
          </li>
          <li>
            Automated analysis uses Google's Gemini AI service (to classify
            reports and check repair photos) and OpenStreetMap (to place your
            address on the map). Department information is read from official
            government websites with Olostep.
          </li>
          <li>We do not sell or share your data for advertising.</li>
        </ul>
        <h2>Photos</h2>
        <p>
          Photos are re-encoded when uploaded, which removes hidden data such as
          camera details and location tags. For repair evidence the location is
          read first, only to check the photo was taken at the reported place.
        </p>
        <h2>Your rights</h2>
        <ul>
          <li>
            <strong>See your data</strong>: download a copy any time from{" "}
            <Link to="/account">My account</Link>.
          </li>
          <li>
            <strong>Delete your account</strong>: also from My account. Your
            personal details are erased; your reports stay on the public record
            without your name.
          </li>
          <li>
            <strong>Withdraw consent</strong>: deleting your account withdraws
            it. Cases already reported continue to be handled.
          </li>
        </ul>
        <h2>Security</h2>
        <p>
          Sign-in uses one-time codes; sessions expire after 12 hours and can be
          ended by signing out. Every official action is recorded in an audit
          log that cannot be edited.
        </p>
      </div>
    </section>
  );
}
