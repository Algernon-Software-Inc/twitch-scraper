import { formatNumber } from "@/lib/dashboard";
import type { Phase } from "./useStreams";

type Props = {
  total: number;
  shown: number;
  viewers: number;
  updatedAt: string;
  phase: Phase;
  found: number;
  profiles: { checked: number; unavailable: number } | null;
  pending: boolean;
  showRefresh: boolean;
  onRefresh: () => void;
};

// The three readings above the table, the load status and the refresh button.
export function Summary({ total, shown, viewers, updatedAt, phase, found, profiles, pending, showRefresh, onRefresh }: Props) {
  const loading = phase === "loading";
  const status = loading
    ? profiles ? `Streamer profiles checked: ${formatNumber(profiles.checked)} of ${formatNumber(found)}.` : "Loading streamers…"
    : pending ? "Filters changed: refresh to apply them." : phase === "done" ? `Loaded ${formatNumber(total)} streamers.` : "";
  return (
    <div className="summary">
      {(total > 0 || updatedAt) && (
        <dl className="readings" id="readings">
          <div className="reading">
            <dt>Streamers shown</dt>
            <dd>
              <span id="shown">{formatNumber(shown)}</span>{" "}
              <span className="of">
                of <span id="total">{formatNumber(total)}</span>
              </span>
            </dd>
          </div>
          <div className="reading reading--cool">
            <dt>Viewers watching them</dt>
            <dd id="viewers">{formatNumber(viewers)}</dd>
          </div>
          {updatedAt && (
            <div className="reading reading--time" id="updated-reading">
              <dt>Roster last fetched</dt>
              <dd id="updated">
                <time dateTime={updatedAt}>
                  {new Date(updatedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "medium" })}
                </time>
              </dd>
            </div>
          )}
        </dl>
      )}
      <div className="actions">
        <p className="status" id="status" role="status">
          <span id="status-text">
            {status}
            {phase === "done" && !!profiles?.unavailable && ` Profile requests failed for ${formatNumber(profiles.unavailable)}; basic data is shown for those streamers.`}
          </span>
          <span id="progress" aria-hidden="true">
            {loading && !profiles && found ? ` ${formatNumber(found)} found so far` : ""}
          </span>
        </p>
        {showRefresh && (
          <button
            className={`btn${pending && !loading ? " btn--primary" : ""}`}
            id="refresh"
            type="button"
            aria-busy={loading}
            onClick={() => !loading && onRefresh()}
          >
            {loading ? "Loading…" : pending ? "Refresh to apply" : "Refresh"}
          </button>
        )}
      </div>
    </div>
  );
}
