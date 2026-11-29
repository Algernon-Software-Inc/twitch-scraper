import { memo } from "react";
import { formatDuration, formatNumber, languageName, type SortDir, type SortKey } from "@/lib/dashboard";
import type { Stream } from "@/lib/types";

const telegramLabel = (url: string) => {
  const path = url.replace(/^https:\/\/t\.me\//, "");
  return /^[A-Za-z0-9_]+$/.test(path) ? `@${path}` : `t.me/${path}`;
};

// Thousands of rows are normal, so a row only renders again when its own data changes.
const Row = memo(function Row({ stream: s, live }: { stream: Stream; live: string }) {
  return (
    <tr>
      <td className="person" title={s.name}>
        <a href={`https://www.twitch.tv/${encodeURIComponent(s.login)}`} target="_blank" rel="noopener noreferrer">
          {s.name}
        </a>
      </td>
      <td className="num viewers">{formatNumber(s.viewers)}</td>
      <td className="muted">{languageName(s.language)}</td>
      <td className={`telegram${s.telegram ? "" : " muted"}`}>
        {s.telegram ? (
          <a href={s.telegram} target="_blank" rel="noopener noreferrer">
            {telegramLabel(s.telegram)}
          </a>
        ) : (
          "—"
        )}
      </td>
      <td className="num muted">{live}</td>
      <td className="title" title={s.title}>
        {s.title}
      </td>
    </tr>
  );
});

type Props = {
  rows: readonly Stream[];
  now: number;
  sort: SortKey;
  dir: SortDir;
  loading: boolean;
  stale: boolean;
  onSort: (key: SortKey) => void;
};

export const StreamTable = memo(function StreamTable({ rows, now, sort, dir, loading, stale, onSort }: Props) {
  const skeleton = loading && rows.length === 0;
  const ariaSort = (key: SortKey) => (key !== sort ? "none" : dir === "asc" ? "ascending" : "descending");
  const header = (key: SortKey, label: string, className?: string) => (
    <th scope="col" className={className} data-sort={key} aria-sort={ariaSort(key)} onClick={() => onSort(key)}>
      <button type="button">{label}</button>
    </th>
  );

  return (
    <table className="ledger" id="ledger" aria-busy={loading} data-stale={loading && stale ? "" : undefined}>
      <caption className="visually-hidden">Streamers live in the chosen category</caption>
      <colgroup>
        <col className="c-name" />
        <col className="c-viewers" />
        <col className="c-language" />
        <col className="c-telegram" />
        <col className="c-live" />
        <col className="c-title" />
      </colgroup>
      <thead>
        <tr>
          {header("name", "Streamer")}
          {header("viewers", "Viewers", "num")}
          {header("language", "Language")}
          <th scope="col" className="c-telegram">
            Telegram
          </th>
          {header("live", "Live for", "num")}
          <th scope="col" className="c-title">
            Title
          </th>
        </tr>
      </thead>
      <tbody id="rows">
        {skeleton
          ? Array.from({ length: 8 }, (_, i) => (
              <tr key={i} className="skeleton">
                {Array.from({ length: 6 }, (_, j) => (
                  <td key={j}>
                    <span className="ghost" />
                  </td>
                ))}
              </tr>
            ))
          : rows.map((s) => <Row key={s.id} stream={s} live={formatDuration(now - Date.parse(s.startedAt ?? ""))} />)}
      </tbody>
    </table>
  );
});
