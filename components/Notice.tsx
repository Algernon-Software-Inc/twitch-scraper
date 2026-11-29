import { formatNumber, languageName, serverFiltered, SIDECAR_LANGUAGES } from "@/lib/dashboard";
import type { Category } from "@/lib/types";
import type { StreamsState } from "./useStreams";

export type NoticeAction = "choose" | "retry" | "more" | "clear";

export type Note = {
  head: string;
  body: string;
  action?: NoticeAction;
  label?: string;
  primary?: boolean;
  error?: boolean;
};

// What the results area says when the table alone cannot: no category, errors, empty or capped lists.
export function describeNotice(game: Category | null, state: StreamsState, langs: ReadonlySet<string>, total: number, shown: number): Note | null {
  const { phase } = state;
  if (!game) {
    return { head: "No category selected.", body: "Pick one to list everyone who is live in it.", action: "choose", label: "Choose a category", primary: true };
  }
  if (phase === "error") {
    const kept = total ? ` The ${formatNumber(total)} streamers already loaded are shown below.` : "";
    return { head: "Could not load streamers.", body: state.error + kept, action: "retry", label: "Try again", error: true };
  }
  const picked = [...langs].map(languageName).join(", ");
  if (phase === "done" && !total) {
    if (langs.size) {
      return { head: `Nobody is live in ${game.name} in ${picked}.`, body: "Clear the language filter or try another language.", action: "clear", label: "Clear filters" };
    }
    return { head: `Nobody is live in ${game.name}.`, body: "Streamers appear here as soon as a channel goes live in this category.", action: "retry", label: "Refresh" };
  }
  if (phase === "done" && !shown) {
    return { head: "No streamers match these filters.", body: "Loosen the viewer or follower range or clear the language selection.", action: "clear", label: "Clear filters" };
  }
  if (phase === "done" && serverFiltered(state.source) && !state.complete) {
    const cap = state.perLanguageLimit;
    if (langs.size) {
      return {
        head: `Showing ${formatNumber(total)} live channels in ${picked}.`,
        body: `Twitch's first page returns up to ${cap} channels per language. Clear the language filter to load more languages, or use the official Twitch API for every streamer.`,
      };
    }
    const totalLanguages = state.languages.length || SIDECAR_LANGUAGES;
    const loaded = state.loadedLanguages.size;
    const canMore = loaded < totalLanguages;
    const head = loaded
      ? `Showing ${formatNumber(total)} live channels. ${loaded} of ${totalLanguages} language pages loaded.`
      : `Showing the top ${formatNumber(total)} live channels.`;
    const body = canMore
      ? `Each language page returns up to ${cap} streams. Load more languages to widen the list; only the official Twitch API can return every streamer.`
      : `All ${totalLanguages} language pages are loaded, but each page is capped at ${cap}. The official Twitch API is required for the complete list.`;
    return canMore ? { head, body, action: "more", label: "Load more", primary: true } : { head, body };
  }
  return null;
}

export function Notice({ note, onAction }: { note: Note | null; onAction: (action: NoticeAction) => void }) {
  if (!note) return null;
  const { action } = note;
  return (
    <div className="notice" id="notice">
      <p className={`notice__head${note.error ? " is-error" : ""}`}>{note.head}</p>
      <p className="notice__body">{note.body}</p>
      {action && (
        <button className={`btn${note.primary ? " btn--primary" : ""}`} type="button" data-action={action} onClick={() => onAction(action)}>
          {note.label}
        </button>
      )}
    </div>
  );
}
