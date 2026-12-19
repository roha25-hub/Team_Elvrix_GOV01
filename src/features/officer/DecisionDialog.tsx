import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { demo } from "@/hooks/useGrievances";
import { authApi } from "@/services/http";
import { MapPin, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Grievance } from "@/types/grievance";
import { useOfficerAction } from "@/hooks/useGrievances";
import { PhotoField, usePhoto } from "@/features/PhotoField";
import { actions, departments, type Decision } from "./model";
export function DecisionDialog({
  g,
  type,
  close,
  success,
  restoreFocus,
}: {
  g: Grievance;
  type: Decision;
  close: () => void;
  restoreFocus: () => void;
  success: (message: string) => void;
}) {
  const mutation = useOfficerAction();
  const [revision] = useState(g.history?.length ?? 0);
  const photo = usePhoto();
  const [error, setError] = useState("");
  const [label, description] = actions[type];
  const live = useQuery({
    queryKey: ["departments", g.id],
    queryFn: () => authApi.departments(g.id),
    enabled: !demo && type === "transfer",
  });
  const options = demo ? departments : (live.data ?? []);
  const needsNote = !["claim", "accept", "approve"].includes(type);
  const where = useSiteLocation(type === "propose" && !demo);
  const blocked = mutation.isPending || photo.busy || !!photo.error;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (blocked) return;
    const form = new FormData(e.currentTarget);
    const note = String(form.get("note") ?? "").trim();
    if (needsNote && !note) {
      setError("Enter a reason or findings before confirming.");
      return;
    }
    setError("");
    mutation.mutate(
      {
        type,
        id: g.id,
        revision,
        note,
        department: form.get("department")?.toString(),
        verified: form.has("verified"),
        photo: photo.src,
        ...(where.coords
          ? { latitude: where.coords[0], longitude: where.coords[1] }
          : {}),
      },
      {
        onSuccess: (updated) =>
          success(updated.history?.at(-1)?.message ?? "Case updated."),
      },
    );
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-20 bg-slate-950/40" />
        <Dialog.Content
          className="ops-dialog"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocus();
          }}
        >
          <Dialog.Close disabled={mutation.isPending} aria-label="Close dialog">
            <X size={20} />
          </Dialog.Close>
          <Dialog.Title>{label}</Dialog.Title>
          <Dialog.Description>{description}</Dialog.Description>
          <p className="ops-context">
            {demo ? "Demo only" : "Recorded under your name"} · {g.id} ·{" "}
            {g.department}
          </p>
          <form onSubmit={submit}>
            {type === "transfer" && (
              <label>
                Receiving department
                <select required name="department" defaultValue="">
                  <option value="">Choose department</option>
                  {options
                    .filter((name) => name !== g.department)
                    .map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                </select>
              </label>
            )}
            {needsNote && (
              <label>
                {type === "propose"
                  ? "Inspection findings"
                  : type === "review"
                    ? "Dispute review and next steps"
                    : type === "request"
                      ? "Evidence required"
                      : "Reason"}
                <textarea name="note" required rows={3} maxLength={800} />
              </label>
            )}
            {type === "propose" && <PhotoField photo={photo} />}
            {type === "propose" && !demo && (
              <p className="ops-context" role="status">
                <MapPin size={14} aria-hidden />{" "}
                {where.state === "locating"
                  ? "Getting your location to attach to the evidence…"
                  : where.coords
                    ? `Your location is attached (accurate to about ${where.accuracy} m).`
                    : "Location not available. The evidence will be marked as having no location; allow location access and reopen this form if you are at the site."}
              </p>
            )}
            {(type === "approve" || type === "propose") && (
              <label className="ops-check">
                <input name="verified" type="checkbox" required />
                {type === "approve"
                  ? "I reviewed the evidence, location and remaining work and confirm the resolution."
                  : "I confirm the work is complete at " + g.location + "."}
              </label>
            )}
            {(error || mutation.error) && (
              <p role="alert">{error || mutation.error?.message}</p>
            )}
            <div className="ops-buttons">
              <Button
                variant="outline"
                type="button"
                onClick={close}
                disabled={mutation.isPending}
              >
                Cancel
              </Button>
              <Button
                variant={
                  type === "reject"
                    ? "danger"
                    : type === "approve"
                      ? "confirm"
                      : "default"
                }
                type="submit"
                disabled={blocked}
              >
                {mutation.isPending
                  ? "Saving…"
                  : "Confirm " + label.toLowerCase()}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** The officer's current position, used to check that repair evidence was captured on site. */
function useSiteLocation(enabled: boolean) {
  const [state, setState] = useState<{
    state: "idle" | "locating" | "done";
    coords?: [number, number];
    accuracy?: number;
  }>({ state: "idle" });
  useEffect(() => {
    if (!enabled || !navigator.geolocation) return;
    setState({ state: "locating" });
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        setState({
          state: "done",
          coords: [coords.latitude, coords.longitude],
          accuracy: Math.round(coords.accuracy),
        }),
      () => setState({ state: "done" }),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  }, [enabled]);
  return state;
}
