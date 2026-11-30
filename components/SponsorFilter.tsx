import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { formatNumber } from "@/lib/dashboard";
import { SPONSOR_CATEGORY_LABELS } from "@/lib/sponsors";
import type { SponsorCategory } from "@/lib/types";

type CategoryOption = { id: SponsorCategory; count: number };
type BrandOption = { id: string; name: string; count: number };
type Option = { token: string; label: string; count: number };

type Props = {
  selected: ReadonlySet<string>;
  any: number;
  categories: readonly CategoryOption[];
  brands: readonly BrandOption[];
  onToggle: (token: string, checked: boolean) => void;
};

// The sponsor filter: the same floating chip menu as the language filter. Several choices combine with "or".
export function SponsorFilter({ selected, any, categories, brands, onToggle }: Props) {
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
    { token: "any", label: "Has a sponsor", count: any },
    ...categories.map((category) => ({ token: `category:${category.id}`, label: SPONSOR_CATEGORY_LABELS[category.id], count: category.count })),
  ];
  // Selected brands lead, then the most common ones.
  const brandOptions: Option[] = brands
    .map((brand) => ({ token: `brand:${brand.id}`, label: brand.name, count: brand.count }))
    .sort((a, b) => Number(selected.has(b.token)) - Number(selected.has(a.token)) || b.count - a.count || a.label.localeCompare(b.label));

  const labels = new Map([...options, ...brandOptions].map((option) => [option.token, option.label]));
  const picked = [...selected].map((token) => labels.get(token) ?? token.replace(/^(?:category|brand):/, ""));
  const summary = picked.length === 0 ? "Any" : picked.length <= 2 ? picked.join(", ") : `${picked.length} sponsors`;

  const chip = ({ token, label, count }: Option) => {
    const id = `sponsor-${token}`;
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
    <div className="field f-sponsor f-menu">
      <span className="label" aria-hidden="true">
        Sponsor
      </span>
      <details id="sponsors" ref={root} open={open} onKeyDown={onKeyDown}>
        <summary
          className="input"
          onClick={(event) => {
            event.preventDefault();
            setOpen(!open);
          }}
        >
          <span className="visually-hidden">Sponsor: </span>
          <span id="sponsors-summary">{summary}</span>
        </summary>
        <div className="langs__panel">
          <div className="chips" id="sponsor-chips">
            {options.map(chip)}
          </div>
          {brandOptions.length > 0 && (
            <>
              <p className="help">Brands</p>
              <div className="chips">{brandOptions.map(chip)}</div>
            </>
          )}
          <p className="help">None selected shows every streamer.</p>
        </div>
      </details>
    </div>
  );
}
