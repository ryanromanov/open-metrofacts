import type { Manifest, Site } from "../../shared/types.ts";
import { el, json } from "./dom.ts";
import { feedback } from "./format.ts";

// The sources behind the site, grouped by who publishes them.
const box = document.getElementById("publishers")!;
try {
  const { states, email } = await json<Site>("site.json");
  const manifests = await Promise.all(states.map((s) => json<Manifest>(`${s.id}/manifest.json`)));
  // Most sources cover every state, so each is listed once.
  const sources = new Map(manifests.flatMap((m) => m.sources).map((s) => [s.id, s])).values();
  for (const [publisher, theirs] of Map.groupBy(sources, (s) => s.publisher)) {
    box.append(
      el("h2", { textContent: publisher }),
      el("ul", {}, ...theirs.map((s) => el("li", {}, el("a", { href: s.url, textContent: s.name })))),
      ...[...new Set(theirs.flatMap((s) => s.notice ?? []))].map((textContent) => el("p", { className: "muted", textContent })));
  }
  if (email) box.before(el("p", {}, "See something wrong, or know a source we should add? ", el("a", { href: feedback(email, "the data"), textContent: "Send feedback" }), "."));
} catch {
  box.append(el("p", { textContent: "The list of sources didn't load. Try reloading the page." }));
}
