import type { Manifest } from "../../shared/types.ts";
import { el, json } from "./dom.ts";

// The sources behind the site, grouped by who publishes them.
const box = document.getElementById("publishers")!;
try {
  const { sources } = await json<Manifest>("manifest.json");
  for (const [publisher, theirs] of Map.groupBy(sources, (s) => s.publisher)) {
    box.append(
      el("h2", { textContent: publisher }),
      el("ul", {}, ...theirs.map((s) => el("li", {}, el("a", { href: s.url, textContent: s.name })))),
      ...[...new Set(theirs.flatMap((s) => s.notice ?? []))].map((textContent) => el("p", { className: "muted", textContent })));
  }
} catch {
  box.append(el("p", { textContent: "The list of sources didn't load. Try reloading the page." }));
}
