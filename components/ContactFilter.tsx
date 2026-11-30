import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { CONTACT_LABEL, formatNumber } from "@/lib/dashboard";
import type { ContactKind } from "@/lib/types";

type Option = { token: string; label: string; count: number };

type Props = {
  selected: ReadonlySet<string>;
  any: number;
  none: number;
  kinds: ReadonlyMap<ContactKind, number>;
  onToggle: (token: string, checked: boolean) => void;
};

// The contacts filter: the same floating chip menu as the sponsor filter. Several choices combine with "or".
export function ContactFilter({ selected, any, none, kinds, onToggle }: Props) {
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

  const options: Option[] = [
    { token: "any", label: "Has contacts", count: any },
    { token: "none", label: "No contacts", count: none },
  ];
  // Selected kinds lead, then the most common ones.
  const kindOptions: Option[] = (Object.keys(CONTACT_LABEL) as ContactKind[])
    .map((kind) => ({ token: `kind:${kind}`, label: CONTACT_LABEL[kind], count: kinds.get(kind) ?? 0 }))
    .filter((option) => option.count > 0 || selected.has(option.token))
    .sort((a, b) => Number(selected.has(b.token)) - Number(selected.has(a.token)) || b.count - a.count || a.label.localeCompare(b.label));

  const labels = new Map([...options, ...kindOptions].map((option) => [option.token, option.label]));
  const picked = [...selected].map((token) => labels.get(token) ?? token);
  const summary = picked.length === 0 ? "Any" : picked.length <= 2 ? picked.join(", ") : `${picked.length} selected`;

  const chip = ({ token, label, count }: Option) => {
    const id = `contact-${token}`;
    const checked = selected.has(token);
    return (
      <span className="chip" key={token} data-empty={count === 0 && !checked ? "" : undefined}>
        <input type="checkbox" id={id} value={token} checked={checked} onChange={(event) => onToggle(token, event.currentTarget.checked)} />
        <label htmlFor={id}>
          {label} <span className="num">{formatNumber(count)}</span>
        </label>
      </span>
    );
  };

  return (
    <div className="field f-contacts f-menu">
      <span className="label" aria-hidden="true">
        Contacts
      </span>
      <details id="contacts" ref={root} open={open} onKeyDown={onKeyDown}>
        <summary
          className="input"
          onClick={(event) => {
            event.preventDefault();
            setOpen(!open);
          }}
        >
          <span className="visually-hidden">Contacts: </span>
          <span id="contacts-summary">{summary}</span>
        </summary>
        <div className="langs__panel">
          <div className="chips">{options.map(chip)}</div>
          {kindOptions.length > 0 && (
            <>
              <p className="help">Platforms</p>
              <div className="chips">{kindOptions.map(chip)}</div>
            </>
          )}
          <p className="help">None selected shows every streamer.</p>
        </div>
      </details>
    </div>
  );
}
