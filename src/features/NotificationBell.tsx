import { useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { useNavigate } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notificationsApi } from "@/services/http";
import { useSession } from "@/hooks/useSession";
import "@/styles/realworld.css";

const when = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

/** Header bell: case updates for the signed-in citizen or official. Checks every minute. */
export function NotificationBell() {
  const { data: user } = useSession();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const navigate = useNavigate();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["notifications"],
    queryFn: ({ signal }) => notificationsApi.list(signal),
    enabled: !!user,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const markRead = useMutation({
    mutationFn: () => notificationsApi.read(),
    onSuccess: () => client.invalidateQueries({ queryKey: ["notifications"] }),
  });
  const unread = query.data?.unread ?? 0;
  useEffect(() => {
    if (open && unread && !markRead.isPending) markRead.mutate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, unread]);

  useEffect(() => {
    if (!open) return;
    function dismiss(e: Event) {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  if (!user) return null;
  const staff = user.role !== "citizen";

  return (
    <div
      className="bell"
      ref={box}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        className="bell-button"
        aria-expanded={open}
        aria-label={
          unread ? `Notifications, ${unread} unread` : "Notifications"
        }
        onClick={() => {
          setOpen(!open);
        }}
      >
        <Bell size={20} />
        {unread > 0 && (
          <span className="bell-count" aria-hidden>
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="bell-panel" role="dialog" aria-label="Notifications">
          <strong>Notifications</strong>
          {query.isError ? (
            <p className="bell-empty">Could not load notifications.</p>
          ) : query.isPending ? (
            <p className="bell-empty" role="status">
              Loading…
            </p>
          ) : !query.data.items.length ? (
            <p className="bell-empty">
              Nothing yet. Updates about your cases will appear here.
            </p>
          ) : (
            <ul>
              {query.data.items.map((n) => (
                <li key={n.id} data-unread={!n.read}>
                  <button
                    disabled={!n.caseId}
                    onClick={() => {
                      setOpen(false);
                      if (n.caseId)
                        navigate(
                          (staff ? "/officer/" : "/citizen/") +
                            encodeURIComponent(n.caseId),
                        );
                    }}
                  >
                    <span className="bell-title">{n.title}</span>
                    <span className="bell-body">{n.body}</span>
                    <time dateTime={n.at}>{when.format(new Date(n.at))}</time>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
