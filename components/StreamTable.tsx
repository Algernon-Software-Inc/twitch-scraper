import { memo, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { CONTACT_LABEL, formatDuration, formatNumber, type SortKey, type SortSpec } from "@/lib/dashboard";
import { SPONSOR_CATEGORY_LABELS } from "@/lib/sponsors";
import type { Contact, Stream } from "@/lib/types";

const telegramLabel = (url: string) => {
  const path = url.replace(/^https:\/\/t\.me\//, "").replace(/\?direct$/, "");
  return /^[A-Za-z0-9_]+$/.test(path) ? `@${path}` : `t.me/${path}`;
};

type OpenHandler = (stream: Stream, via: "twitch" | "telegram") => void;

const bareUrl = (value: string) => value.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

function ContactLink({ stream, contact, onOpen, children }: { stream: Stream; contact: Contact; onOpen: OpenHandler; children: ReactNode }) {
  const email = contact.kind === "email";
  const track = contact.kind === "telegram" ? () => onOpen(stream, "telegram") : undefined;
  return (
    <a
      href={email ? `mailto:${contact.value}` : contact.value}
      target={email ? undefined : "_blank"}
      rel={email ? undefined : "noopener noreferrer"}
      title={contact.label ?? contact.value}
      onClick={track}
      onAuxClick={track}
    >
      {children}
    </a>
  );
}

type PopPosition = { left: number; top?: number; bottom?: number };

// A hover/focus popover fixed to the viewport, so a table cell's overflow cannot clip it.
function usePopover() {
  const [pop, setPop] = useState<PopPosition | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (!pop) return;
    const close = () => setPop(null);
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [pop]);
  const cancel = () => window.clearTimeout(timer.current);
  const hide = () => {
    cancel();
    timer.current = window.setTimeout(() => setPop(null), 150);
  };
  const show = (trigger: HTMLElement) => {
    cancel();
    const rect = trigger.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - 328));
    setPop(rect.bottom + 280 > window.innerHeight ? { left, bottom: window.innerHeight - rect.top + 4 } : { left, top: rect.bottom + 4 });
  };
  return { pop, setPop, cancel, hide, show };
}

function ContactsCell({ stream, onOpen }: { stream: Stream; onOpen: OpenHandler }) {
  const { pop, setPop, cancel, hide, show } = usePopover();

  const contacts: Contact[] =
    stream.contacts?.length
      ? stream.contacts
      : stream.telegram
        ? [{ kind: "telegram", value: stream.telegram, label: null }]
        : [];
  if (!contacts.length) return <td className="contacts-cell muted">—</td>;
  // Several invite links can point at the same platform; show one label per kind.
  const display = contacts.filter((contact, index) => contacts.findIndex((other) => other.kind === contact.kind) === index);
  const shown = display.slice(0, 3);
  const more = display.length - shown.length;


  return (
    <td className="contacts-cell">
      <div className="contacts">
        {shown.map((contact) => (
          <ContactLink key={`${contact.kind}|${contact.value}`} stream={stream} contact={contact} onOpen={onOpen}>
            {contact.kind === "telegram" ? telegramLabel(contact.value) : CONTACT_LABEL[contact.kind]}
          </ContactLink>
        ))}
        {more > 0 && (
          <button
            type="button"
            className="more"
            aria-haspopup="dialog"
            aria-expanded={pop !== null}
            onMouseEnter={(event) => show(event.currentTarget)}
            onMouseLeave={hide}
            onFocus={(event) => show(event.currentTarget)}
            onBlur={hide}
            onClick={(event) => (pop ? setPop(null) : show(event.currentTarget))}
          >
            +{more}
          </button>
        )}
      </div>
      {pop && (
        <div className="contacts-pop" role="dialog" aria-label={`All contacts for ${stream.name}`} style={pop} onMouseEnter={cancel} onMouseLeave={hide}>
          <p className="contacts-pop__title">{stream.name}</p>
          <ul>
            {contacts.map((contact) => (
              <li key={`${contact.kind}|${contact.value}`}>
                <span className="contacts-pop__kind">{CONTACT_LABEL[contact.kind]}</span>
                <ContactLink stream={stream} contact={contact} onOpen={onOpen}>
                  {contact.kind === "email" ? contact.value : contact.kind === "telegram" ? telegramLabel(contact.value) : bareUrl(contact.value)}
                </ContactLink>
              </li>
            ))}
          </ul>
        </div>
      )}
    </td>
  );
}

function SponsorCell({ stream }: { stream: Stream }) {
  const { pop, setPop, cancel, hide, show } = usePopover();
  const sponsors = stream.sponsors ?? [];
  if (!sponsors.length) return <td className="sponsors-cell muted">—</td>;
  const shown = sponsors.slice(0, 2);
  const more = sponsors.length - shown.length;
  const label = (sponsor: (typeof sponsors)[number]) => (sponsor.discovered ? `${sponsor.name} (auto-discovered)` : sponsor.name);
  return (
    <td className="sponsors-cell">
      <div className="sponsors">
        {shown.map((sponsor) => (
          <span className="sponsor" data-brand={sponsor.id} data-discovered={sponsor.discovered ? "" : undefined} title={label(sponsor)} key={sponsor.id}>
            {sponsor.name}
          </span>
        ))}
        {more > 0 && (
          <button
            type="button"
            className="more"
            aria-haspopup="dialog"
            aria-expanded={pop !== null}
            onMouseEnter={(event) => show(event.currentTarget)}
            onMouseLeave={hide}
            onFocus={(event) => show(event.currentTarget)}
            onBlur={hide}
            onClick={(event) => (pop ? setPop(null) : show(event.currentTarget))}
          >
            +{more}
          </button>
        )}
      </div>
      {pop && (
        <div className="contacts-pop contacts-pop--sponsors" role="dialog" aria-label={`All sponsors for ${stream.name}`} style={pop} onMouseEnter={cancel} onMouseLeave={hide}>
          <p className="contacts-pop__title">{stream.name}</p>
          <ul>
            {sponsors.map((sponsor) => (
              <li key={sponsor.id}>
                <span className="sponsor" data-brand={sponsor.id} data-discovered={sponsor.discovered ? "" : undefined} title={label(sponsor)}>
                  {sponsor.name}
                </span>
                <span className="contacts-pop__kind">{sponsor.categories.map((category) => SPONSOR_CATEGORY_LABELS[category]).join(", ")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </td>
  );
}

// Thousands of rows are normal, so a row only renders again when its own data changes.
const Row = memo(function Row({
  stream: s,
  live,
  opened,
  onOpen,
  onUnmark,
}: {
  stream: Stream;
  live: string;
  opened: boolean;
  onOpen: OpenHandler;
  onUnmark: (stream: Stream) => void;
}) {
  return (
    <tr data-id={s.id} data-opened={opened ? "" : undefined} data-offline={s.live === false ? "" : undefined}>
      <td className="person" title={s.name}>
        <div className="person__line">
        <a href={`https://www.twitch.tv/${encodeURIComponent(s.login)}`} target="_blank"
          rel="noopener noreferrer"
          onClick={() => onOpen(s, "twitch")}
          onAuxClick={() => onOpen(s, "twitch")}
        >
          {s.name}
        </a>
        {opened && (
          <button type="button" className="opened-badge" title="Click to mark as not opened" onClick={() => onUnmark(s)}>
            Opened
          </button>
        )}
        </div>
      </td>
      <td className="num viewers">{formatNumber(s.viewers)}</td>
      <td className="num muted">{s.followers == null ? "—" : formatNumber(s.followers)}</td>
      <ContactsCell stream={s} onOpen={onOpen} />
      <SponsorCell stream={s} />
      <td>
        <span className={`status-badge${s.live === false ? "" : " status-badge--live"}`}>{s.live === false ? "Offline" : "Live"}</span>
      </td>
      <td className="num muted">{live}</td>
      <td className="stats-cell">
        <a href={`https://sullygnome.com/channel/${encodeURIComponent(s.login)}`} target="_blank" rel="noopener noreferrer" title={`${s.name} statistics on SullyGnome`}>
          Stats
        </a>
      </td>
      <td className="title" title={s.title}>
        {s.title}
      </td>
    </tr>
  );
});

// Only the rows near the viewport are in the DOM; the rest are one spacer each. Rows are one line tall, so a measured height is enough.
const OVERSCAN = 15;
const ROW_FALLBACK = 44;

type Props = {
  rows: readonly Stream[];
  now: number;
  sorts: readonly SortSpec[];
  loading: boolean;
  stale: boolean;
  opened: ReadonlySet<string>;
  onOpen: OpenHandler;
  onUnmark: (stream: Stream) => void;
  onSort: (key: SortKey) => void;
};

export const StreamTable = memo(function StreamTable({ rows, now, sorts, loading, stale, opened, onOpen, onUnmark, onSort }: Props) {
  const skeleton = loading && rows.length === 0;
  const [nameWidth, setNameWidth] = useState<number | null>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  const nameWidths = useRef({ font: "", widths: new Map<string, number>() });

  // Windowing: which slice of `rows` is rendered, from the scroll position and the measured row height.
  const [span, setSpan] = useState({ start: 0, end: 60 });
  const rowHeight = useRef(ROW_FALLBACK);
  const recompute = useRef<() => void>(() => {});
  useEffect(() => {
    let frame = 0;
    recompute.current = () => {
      const el = body.current;
      if (!el) return;
      const top = -el.getBoundingClientRect().top;
      const height = rowHeight.current;
      const start = Math.max(0, Math.floor(top / height) - OVERSCAN);
      const end = Math.ceil((top + window.innerHeight) / height) + OVERSCAN;
      // Rounded to tens so a slow scroll does not render again on every row.
      const qStart = start - (start % 10);
      const qEnd = end + (10 - (end % 10));
      setSpan((prev) => (prev.start === qStart && prev.end === qEnd ? prev : { start: qStart, end: qEnd }));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(() => ((frame = 0), recompute.current()));
    };
    recompute.current();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
    };
  }, []);
  useEffect(() => {
    recompute.current();
    const first = body.current?.querySelector<HTMLElement>("tr[data-id]");
    const height = first?.getBoundingClientRect().height;
    if (height && Math.abs(height - rowHeight.current) > 0.5) {
      rowHeight.current = height;
      recompute.current();
    }
  }, [rows, span]);

  // The streamer column hugs its widest name instead of taking a fixed share.
  useEffect(() => {
    if (!rows.length) return;
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return;
    const cell = document.querySelector<HTMLElement>("#ledger td.person");
    const font = cell ? getComputedStyle(cell.querySelector("a") ?? cell) : getComputedStyle(document.body);
    context.font = `${font.fontWeight} ${font.fontSize} ${font.fontFamily}`;
    // Measuring thousands of names on every redraw is slow; a name is measured once per font.
    if (nameWidths.current.font !== context.font) nameWidths.current = { font: context.font, widths: new Map() };
    const { widths } = nameWidths.current;
    const measure = (text: string) => {
      let width = widths.get(text);
      if (width === undefined) widths.set(text, (width = context.measureText(text).width));
      return width;
    };
    const badgeWidth = measure("Opened") + 34;
    let widest = measure("Streamer");
    for (const row of rows) widest = Math.max(widest, measure(row.name || row.login) + (opened.has(row.id) ? badgeWidth : 0));
    setNameWidth(Math.ceil(widest) + 20);
  }, [rows, opened]);

  const tableStyle = nameWidth ? ({ "--name-w": `${nameWidth}px` } as CSSProperties) : undefined;
  const dirOf = (key: SortKey) => sorts.find((s) => s.key === key)?.dir;
  const rankOf = (key: SortKey) => (sorts.length > 1 ? sorts.findIndex((s) => s.key === key) + 1 || undefined : undefined);
  const ariaSort = (...keys: SortKey[]) => {
    const dir = keys.map(dirOf).find(Boolean);
    return !dir ? "none" : dir === "asc" ? "ascending" : "descending";
  };
  const sortButton = (key: SortKey, label: string) => (
    <button type="button" data-dir={dirOf(key)} data-rank={rankOf(key)} title="Click again to reverse, once more to remove" onClick={() => onSort(key)}>
      {label}
    </button>
  );
  const header = (key: SortKey, label: string, className?: string) => (
    <th scope="col" className={className} data-sort={key} aria-sort={ariaSort(key)}>
      {sortButton(key, label)}
    </th>
  );

  return (
    <table className="ledger" id="ledger" aria-busy={loading} data-stale={loading && stale ? "" : undefined} style={tableStyle}>
      <caption className="visually-hidden">Streamers live in the chosen category</caption>
      <colgroup>
        <col className="c-name" />
        <col className="c-viewers" />
        <col className="c-followers" />
        <col className="c-contacts" />
        <col className="c-sponsors" />
        <col className="c-status" />
        <col className="c-time" />
        <col className="c-stats" />
        <col className="c-title" />
      </colgroup>
      <thead>
        <tr>
          {header("name", "Streamer")}
          {header("viewers", "Viewers", "num")}
          {header("followers", "Followers", "num")}
          {header("contacts", "Contacts", "c-contacts")}
          {header("sponsors", "Sponsors", "c-sponsors")}
          {header("status", "Status", "c-status")}
          {header("live", "Time", "num c-time")}
          <th scope="col" className="c-stats">Stats</th>
          {header("title", "Title", "c-title")}
        </tr>
      </thead>
      <tbody id="rows" ref={body}>
        {skeleton
          ? Array.from({ length: 8 }, (_, i) => (
              <tr key={i} className="skeleton">
                {Array.from({ length: 9 }, (_, j) => (
                  <td key={j}>
                    <span className="ghost" />
                  </td>
                ))}
              </tr>
            ))
          : (() => {
              const start = Math.min(span.start, rows.length);
              const end = Math.min(span.end, rows.length);
              const height = rowHeight.current;
              return (
                <>
                  {start > 0 && (
                    <tr className="spacer" aria-hidden="true">
                      <td colSpan={9} style={{ height: start * height }} />
                    </tr>
                  )}
                  {rows.slice(start, end).map((s) => (
                    <Row key={s.id} stream={s} live={s.live === false ? `${formatDuration(now - Date.parse(s.startedAt ?? ""))} ago` : formatDuration(now - Date.parse(s.startedAt ?? ""))} opened={opened.has(s.id)} onOpen={onOpen} onUnmark={onUnmark} />
                  ))}
                  {end < rows.length && (
                    <tr className="spacer" aria-hidden="true">
                      <td colSpan={9} style={{ height: (rows.length - end) * height }} />
                    </tr>
                  )}
                </>
              );
            })()}
      </tbody>
    </table>
  );
});
