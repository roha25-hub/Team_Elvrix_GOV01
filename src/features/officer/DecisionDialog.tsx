import * as Dialog from "@radix-ui/react-dialog";
import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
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
  const needsNote = !["claim", "accept", "approve"].includes(type);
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
            Demo only · {g.id} · {g.department}
          </p>
          <form onSubmit={submit}>
            {type === "transfer" && (
              <label>
                Receiving department
                <select required name="department" defaultValue="">
                  <option value="">Choose department</option>
                  {departments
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
