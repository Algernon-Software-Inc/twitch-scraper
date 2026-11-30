import { useEffect, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { api, errorMessage } from "@/lib/api";
import { ANY_CATEGORY } from "@/lib/dashboard";
import type { Category } from "@/lib/types";

type Popup =
  | { kind: "loading"; note: string }
  | { kind: "list"; note: string; items: Category[] }
  | { kind: "message"; text: string; error: boolean };

type Props = {
  selected: Category | null;
  onSelect: (category: Category) => void;
  inputRef: Ref<HTMLInputElement>;
};

// A combobox: arrows move, Enter picks, Escape closes.
export function CategoryPicker({ selected, onSelect, inputRef }: Props) {
  // What the user is typing; null shows the chosen category's name.
  const [draft, setDraft] = useState<string | null>(null);
  const [popup, setPopup] = useState<Popup | null>(null);
  const [active, setActive] = useState(-1);
  const seq = useRef(0);
  const top = useRef<Category[] | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const items = popup?.kind === "list" ? popup.items : [];
  const value = draft ?? selected?.name ?? "";

  useEffect(() => {
    if (active >= 0) document.getElementById(`cat-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const show = (next: Popup) => {
    setPopup(next);
    setActive(-1);
  };

  const close = () => {
    seq.current++; // drop any search still in flight
    setPopup(null);
    setActive(-1);
  };

  async function search(query: string) {
    const mine = ++seq.current;
    const note = query ? "" : "Top categories right now";
    show({ kind: "loading", note });
    try {
      const found = query ? await api<Category[]>(`/api/categories?q=${encodeURIComponent(query)}`) : (top.current ??= await api<Category[]>("/api/categories"));
      if (mine !== seq.current) return;
      if (!found.length) {
        show({ kind: "message", text: `No category matches "${query}". Check the spelling or type fewer letters.`, error: false });
        return;
      }
      show({ kind: "list", note, items: !query || "any category".includes(query.toLowerCase()) ? [ANY_CATEGORY, ...found] : found });
    } catch (error) {
      if (mine === seq.current) show({ kind: "message", text: `Category search failed. ${errorMessage(error)} Type again to retry.`, error: true });
    }
  }

  function choose(category: Category) {
    close();
    setDraft(null);
    onSelect(category);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!popup) {
        void search(value.trim());
        return;
      }
      if (!items.length) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive(active < 0 ? (step > 0 ? 0 : items.length - 1) : (active + step + items.length) % items.length);
    } else if (event.key === "Enter" && popup && items.length) {
      event.preventDefault();
      choose(items[Math.max(active, 0)]);
    } else if (event.key === "Escape" && popup) {
      event.preventDefault();
      close();
    }
  }

  const note = popup?.kind === "message" ? "" : (popup?.note ?? "");

  return (
    <div className="field f-category">
      <label htmlFor="category">Category</label>
      <div className="combo">
        <input
          className="input"
          id="category"
          name="category"
          type="text"
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-autocomplete="list"
          aria-expanded={popup !== null}
          aria-controls="options"
          aria-activedescendant={active >= 0 ? `cat-${active}` : undefined}
          placeholder="e.g. Just Chatting"
          ref={inputRef}
          value={value}
          onFocus={(event) => {
            event.currentTarget.select();
            void search("");
          }}
          onChange={(event) => {
            const typed = event.currentTarget.value;
            setDraft(typed);
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => void search(typed.trim()), 250);
          }}
          onBlur={() => {
            window.clearTimeout(timer.current);
            close();
            setDraft(null);
          }}
          onKeyDown={onKeyDown}
        />
        {/* Keep focus in the field while an option is pressed, so the blur handler does not close the list first. */}
        <div className="popup" id="popup" hidden={popup === null} onMouseDown={(event) => event.preventDefault()}>
          <p className="popup__note" id="popup-note" hidden={!note}>
            {note}
          </p>
          <ul id="options" role="listbox" aria-label="Categories">
            {popup?.kind === "loading" &&
              [0, 1, 2, 3].map((n) => (
                <li key={n} role="presentation" className="ghost-row skeleton">
                  <span className="ghost" />
                </li>
              ))}
            {popup?.kind === "message" && (
              <li role="presentation" className={`message${popup.error ? " is-error" : ""}`}>
                {popup.text}
              </li>
            )}
            {items.map((category, i) => (
              <li key={category.id} role="option" id={`cat-${i}`} aria-selected={i === active} onClick={() => choose(category)}>
                {category.name}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
