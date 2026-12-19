import { useState, useRef } from "react";
import { LocateFixed } from "lucide-react";
export function LocationField({ onBusy }: { onBusy: (busy: boolean) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<"idle" | "busy" | "error" | "ready">(
    "idle",
  );
  function locate() {
    function fail() {
      setState("error");
      onBusy(false);
    }
    if (!navigator.geolocation) return fail();
    setState("busy");
    onBusy(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        if (input.current)
          input.current.value =
            coords.latitude.toFixed(5) + ", " + coords.longitude.toFixed(5);
        setState("ready");
        onBusy(false);
      },
      fail,
      { timeout: 10000, maximumAge: 60000 },
    );
  }
  return (
    <div className="location-field">
      <label>
        Location
        <input
          name="location"
          required
          ref={input}
          list="areas"
          readOnly={state === "busy"}
          maxLength={120}
          placeholder="Street, landmark and city"
          pattern=".*\S.*"
          title="Enter a street or landmark"
          onChange={() => setState("idle")}
        />
      </label>
      <datalist id="areas">
        {["Baner", "Kothrud", "Shivajinagar", "Aundh", "Wakad"].map((area) => (
          <option key={area} value={area + ", Pune"} />
        ))}
      </datalist>
      <button type="button" disabled={state === "busy"} onClick={locate}>
        <LocateFixed size={16} />
        {state === "busy" ? "Locating…" : "Use current location"}
      </button>
      {state === "error" && (
        <p role="alert">
          Location unavailable. Enter a street or landmark instead.
        </p>
      )}
      {state === "ready" && (
        <p role="status">
          Coordinates added. Check or edit them before continuing.
        </p>
      )}
    </div>
  );
}
