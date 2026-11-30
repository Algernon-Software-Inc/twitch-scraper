import { formatNumber } from "@/lib/dashboard";
import type { Phase } from "./useStreams";

type Props = {
  total: number;
  shown: number;
  viewers: number;
  updatedAt: string;
  phase: Phase;
  found: number;
  pending: boolean;
  showRefresh: boolean;
  onRefresh: () => void;
};

// The three readings above the table, the load status and the refresh button.
export function Summary({ total, shown, viewers, updatedAt, phase, found, pending, showRefresh, onRefresh }: Props) {
  const loading = phase === "loading";
  return (
    <div className="summary">
      {total > 0 && (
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
              <dt>Live data as of</dt>
              <dd id="updated">{updatedAt}</dd>
            </div>
          )}
        </dl>
      )}
      <div className="actions">
        <p className="status" id="status" role="status">
          <span id="status-text">
            {loading ? "Loading streamers…" : pending ? "Filters changed: refresh to apply them." : phase === "done" ? `Loaded ${formatNumber(total)} streamers.` : ""}
          </span>
          <span id="progress" aria-hidden="true">
            {loading && found ? ` ${formatNumber(found)} found so far` : ""}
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
