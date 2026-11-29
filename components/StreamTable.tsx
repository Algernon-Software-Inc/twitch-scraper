import { memo } from "react";
import { formatDuration, formatNumber, languageName, type SortDir, type SortKey } from "@/lib/dashboard";
import type { Contact, ContactKind, Stream } from "@/lib/types";

const telegramLabel = (url: string) => {
  const path = url.replace(/^https:\/\/t\.me\//, "").replace(/\?direct$/, "");
  return /^[A-Za-z0-9_]+$/.test(path) ? `@${path}` : `t.me/${path}`;
};

const CONTACT_LABEL: Record<ContactKind, string> = {
  email: "Email",
  telegram: "TG",
  discord: "Discord",
  vk: "VK",
  youtube: "YT",
  boosty: "Boosty",
  donationalerts: "Donate",
  memealerts: "Memes",
  instagram: "IG",
  tiktok: "TikTok",
  kick: "Kick",
  vkplay: "VK Play",
  steam: "Steam",
  website: "Web",
};

type OpenHandler = (stream: Stream, via: "twitch" | "telegram") => void;

function ContactsCell({ stream, onOpen }: { stream: Stream; onOpen: OpenHandler }) {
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
    <td className="contacts-cell" title={contacts.map((contact) => `${contact.kind}: ${contact.value}`).join("\n")}>
      <div className="contacts">
        {shown.map((contact) => {
          const email = contact.kind === "email";
          return (
            <a
              key={`${contact.kind}|${contact.value}`}
              href={email ? `mailto:${contact.value}` : contact.value}
              target={email ? undefined : "_blank"}
              rel={email ? undefined : "noopener noreferrer"}
              title={contact.label ?? contact.value}
              onClick={contact.kind === "telegram" ? () => onOpen(stream, "telegram") : undefined}
              onAuxClick={contact.kind === "telegram" ? () => onOpen(stream, "telegram") : undefined}
            >
              {contact.kind === "telegram" ? telegramLabel(contact.value) : CONTACT_LABEL[contact.kind]}
            </a>
          );
        })}
        {more > 0 && <span className="more">+{more}</span>}
      </div>
    </td>
  );
}

function SponsorCell({ stream }: { stream: Stream }) {
  if (!stream.sponsors?.length) return <td className="sponsors-cell muted">—</td>;
  return (
    <td className="sponsors-cell" title={stream.sponsors.map((sponsor) => sponsor.name).join(", ")}>
      <div className="sponsors">
        {stream.sponsors.map((sponsor) => (
          <span className="sponsor" data-brand={sponsor.id} key={sponsor.id}>
            {sponsor.name}
          </span>
        ))}
      </div>
    </td>
  );
}

// Thousands of rows are normal, so a row only renders again when its own data changes.
const Row = memo(function Row({ stream: s, live, opened, onOpen }: { stream: Stream; live: string; opened: boolean; onOpen: OpenHandler }) {
  return (
    <tr data-opened={opened ? "" : undefined}>
      <td className="person" title={s.name}>
        <a href={`https://www.twitch.tv/${encodeURIComponent(s.login)}`} target="_blank"
          rel="noopener noreferrer"
          onClick={() => onOpen(s, "twitch")}
          onAuxClick={() => onOpen(s, "twitch")}
        >
          {s.name}
        </a>
        {opened && <span className="opened-badge">Opened</span>}
      </td>
      <td className="num viewers">{formatNumber(s.viewers)}</td>
      <td className="num muted">{s.followers == null ? "—" : formatNumber(s.followers)}</td>
      <td className="muted">{languageName(s.language)}</td>
      <ContactsCell stream={s} onOpen={onOpen} />
      <SponsorCell stream={s} />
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
  opened: ReadonlySet<string>;
  onOpen: OpenHandler;
  onSort: (key: SortKey) => void;
};

export const StreamTable = memo(function StreamTable({ rows, now, sort, dir, loading, stale, opened, onOpen, onSort }: Props) {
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
        <col className="c-followers" />
        <col className="c-language" />
        <col className="c-contacts" />
        <col className="c-sponsors" />
        <col className="c-live" />
        <col className="c-title" />
      </colgroup>
      <thead>
        <tr>
          {header("name", "Streamer")}
          {header("viewers", "Viewers", "num")}
          {header("followers", "Followers", "num")}
          {header("language", "Language")}
          <th scope="col" className="c-contacts">
            Contacts
          </th>
          <th scope="col" className="c-sponsors">
            Sponsors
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
                {Array.from({ length: 8 }, (_, j) => (
                  <td key={j}>
                    <span className="ghost" />
                  </td>
                ))}
              </tr>
            ))
          : rows.map((s) => <Row key={s.id} stream={s} live={formatDuration(now - Date.parse(s.startedAt ?? ""))} opened={opened.has(s.id)} onOpen={onOpen} />)}
      </tbody>
    </table>
  );
});
