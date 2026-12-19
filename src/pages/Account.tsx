import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { accountApi } from "@/services/http";
import { roleLabel, useSession } from "@/hooks/useSession";
import "@/styles/realworld.css";

/** The signed-in person's details and their data rights (DPDP Act 2023). */
export default function Account() {
  const { data: user } = useSession();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [confirm, setConfirm] = useState("");
  useEffect(() => {
    document.title = "My account | CivicResolve";
  }, []);

  const download = useMutation({
    mutationFn: accountApi.export,
    onSuccess: (data) => {
      const blob = new Blob([JSON.stringify(data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "civicresolve-my-data.json";
      a.click();
      URL.revokeObjectURL(url);
    },
  });
  const remove = useMutation({
    mutationFn: accountApi.remove,
    onSuccess: () => {
      client.clear();
      client.setQueryData(["session"], null);
      navigate("/", { replace: true });
    },
  });

  if (!user) return null;
  const citizen = user.role === "citizen";
  return (
    <section className="rw-page" style={{ maxWidth: 760 }}>
      <div>
        <p className="kicker">Account</p>
        <h1>My account</h1>
      </div>
      <div className="rw-card">
        <h2>Your details</h2>
        <dl
          className="rw-prose"
          style={{
            display: "grid",
            gridTemplateColumns: "max-content 1fr",
            gap: "6px 16px",
            margin: 0,
          }}
        >
          <dt>Name</dt>
          <dd style={{ margin: 0 }}>{user.name ?? "-"}</dd>
          <dt>Mobile</dt>
          <dd style={{ margin: 0 }}>{user.phone}</dd>
          {user.aadhaar && (
            <>
              <dt>Aadhaar</dt>
              <dd style={{ margin: 0 }}>
                {user.aadhaar} (only the last 4 digits are kept)
              </dd>
            </>
          )}
          <dt>Account type</dt>
          <dd style={{ margin: 0 }}>
            {roleLabel[user.role]}
            {user.department ? " · " + user.department : ""}
          </dd>
        </dl>
      </div>
      <div className="rw-card">
        <h2>Download your data</h2>
        <p>
          A copy of everything CivicResolve holds about you: your profile,
          reports, disputes and recent sign-ins, as a JSON file.
        </p>
        <Button
          variant="outline"
          disabled={download.isPending}
          onClick={() => download.mutate()}
        >
          <Download size={16} />{" "}
          {download.isPending ? "Preparing…" : "Download my data"}
        </Button>
        {download.error && (
          <p className="rw-note" data-tone="bad">
            {download.error.message}
          </p>
        )}
      </div>
      {citizen ? (
        <div className="rw-card rw-danger">
          <h2>Delete my account</h2>
          <p>
            Your name, mobile number and Aadhaar details are erased and you are
            signed out. Your reports stay on the public record without your name
            (with phone numbers and other personal details removed), so the work
            on them remains accountable. This cannot be undone. Read the{" "}
            <Link to="/privacy">privacy notice</Link>.
          </p>
          <label className="rw-field" style={{ maxWidth: 320 }}>
            Type DELETE to confirm
            <input
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="off"
              style={{
                minHeight: 40,
                padding: "0 10px",
                border: "1px solid var(--color-border)",
                borderRadius: 10,
              }}
            />
          </label>
          <div className="rw-actions" style={{ marginTop: 12 }}>
            <Button
              variant="danger"
              disabled={confirm !== "DELETE" || remove.isPending}
              onClick={() => remove.mutate()}
            >
              <Trash2 size={16} />{" "}
              {remove.isPending ? "Deleting…" : "Delete my account"}
            </Button>
          </div>
          {remove.error && (
            <p className="rw-note" data-tone="bad">
              {remove.error.message}
            </p>
          )}
        </div>
      ) : (
        <p className="rw-note">
          Staff accounts are closed by an administrator.
        </p>
      )}
    </section>
  );
}
