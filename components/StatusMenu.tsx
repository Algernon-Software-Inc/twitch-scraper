import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { formatNumber, OFFLINE_DAYS, type OfflineDays, type StatusToken } from "@/lib/dashboard";

type Props = {
  selected: ReadonlySet<StatusToken>;
  live: number;
  offline: number;
  offlineDays: OfflineDays;
  offlineDisabled: boolean;
  onToggle: (token: StatusToken, checked: boolean) => void;
  onDays: (days: OfflineDays) => void;
  // A choice the loaded rows do not reflect yet: the field is marked until the page is refreshed.
  pending: boolean;
};

// The status filter: the same floating chip menu as the other filters. Choosing Offline also loads the
// channels that streamed recently, so that is where the look-back window lives. Nothing chosen shows live streamers.
export function StatusMenu({ selected, live, offline, offlineDays, offlineDisabled, onToggle, onDays, pending }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [open]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && open) {
      setOpen(false);
      root.current?.querySelector("summary")?.focus();
    }
  }

  const chips = [
    { token: "live" as const, label: "Live", count: live, disabled: false },
    { token: "offline" as const, label: "Offline", count: offline, disabled: offlineDisabled },
  ];
  const picked = chips.filter((chip) => selected.has(chip.token)).map((chip) => (chip.token === "offline" ? `Offline (${offlineDays === 1 ? "24 h" : `${offlineDays} d`})` : chip.label));
  const summary = picked.length > 0 ? picked.join(", ") : offlineDisabled ? "Live" : `Live, Offline (${offlineDays === 1 ? "24 h" : `${offlineDays} d`})`;

  return (
    <div className="field f-status f-menu" data-pending={pending ? "" : undefined}>
      <span className="label" aria-hidden="true">
        Status
      </span>
      <details id="status" ref={root} open={open} onKeyDown={onKeyDown}>
        <summary
          className="input"
          onClick={(event) => {
            event.preventDefault();
            setOpen(!open);
          }}
        >
          <span className="visually-hidden">Status: </span>
          <span id="status-summary">{summary}</span>
        </summary>
        <div className="langs__panel langs__panel--narrow">
          <div className="chips">
            {chips.map(({ token, label, count, disabled }) => {
              const id = `status-${token}`;
              const checked = selected.has(token);
              return (
                <span className="chip" key={token} data-empty={(count === 0 || disabled) && !checked ? "" : undefined}>
                  <input type="checkbox" id={id} value={token} checked={checked} disabled={disabled} onChange={(event) => onToggle(token, event.currentTarget.checked)} />
                  <label htmlFor={id}>
                    {label} <span className="num">{formatNumber(count)}</span>
                  </label>
                </span>
              );
            })}
          </div>
          <label className="status-days" htmlFor="status-days">
            Offline streamers from the last
            <select
              id="status-days"
              className="input input--inline"
              value={offlineDays}
              disabled={offlineDisabled || (selected.size > 0 && !selected.has("offline"))}
              onChange={(event) => onDays(Number(event.target.value) as OfflineDays)}
            >
              {OFFLINE_DAYS.map((days) => (
                <option key={days} value={days}>
                  {days === 1 ? "24 hours" : `${days} days`}
                </option>
              ))}
            </select>
          </label>
          <p className="help">{offlineDisabled ? "Offline streamers need a specific category." : "None selected shows live and offline streamers."}</p>
        </div>
      </details>
    </div>
  );
}
