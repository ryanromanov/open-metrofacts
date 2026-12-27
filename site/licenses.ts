import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { Plugin } from "vite";
import config from "../config.json" with { type: "json" };

/** The packages the site ships to visitors. What they depend on is found from here. */
const SHIPPED = ["maplibre-gl", "@fontsource/lato"];
const folder = (name: string) => new URL(`../node_modules/${name}/`, import.meta.url);

export type License = { name: string; version: string; text: string };

/** The full license of every shipped package, and of everything those packages use. */
export function licenses(): License[] {
  const found = new Map<string, License>();
  const add = (name: string) => {
    if (found.has(name) || name.startsWith("@types/")) return; // types never reach the browser
    const { version, dependencies = {} } = JSON.parse(readFileSync(new URL("package.json", folder(name)), "utf8")) as { version: string; dependencies?: Record<string, string> };
    found.set(name, { name, version, text: licenseText(name) });
    Object.keys(dependencies).forEach(add);
  };
  SHIPPED.forEach(add);
  return [...found.values()];
}

function licenseText(name: string): string {
  const file = readdirSync(folder(name)).find((f) => /^licen[sc]e(\.|$)/i.test(f));
  if (file) return readFileSync(new URL(file, folder(name)), "utf8").trim();
  const readme = new URL("README.md", folder(name));
  const section = existsSync(readme) ? readFileSync(readme, "utf8").split(/^#+ licen[sc]e\b.*$/im)[1]?.trim() : undefined;
  if (!section) throw new Error(`No license text found for ${name}`);
  return section;
}

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** Fills in names from config.json on every page and the list on licenses.html, and adds the picture for shared links. */
export const fillPages = (): Plugin => ({
  name: "fill-pages",
  // These need fixed names: apps read the picture by its full address, and some browsers ask for /favicon.ico whatever the page says.
  generateBundle() {
    for (const fileName of ["preview.png", "favicon.ico"]) this.emitFile({ type: "asset", fileName, source: readFileSync(new URL(`images/${fileName}`, import.meta.url)) });
  },
  transformIndexHtml: (html) => html
    .replaceAll("%SITE%", () => escape(config.displayName))
    .replaceAll("%ADDRESS%", () => escape(config.address))
    .replaceAll("%STATE%", () => escape(new Intl.ListFormat("en").format(config.states.map((s) => s.name))))
    .replaceAll("%REGION%", () => escape(config.states.find((s) => "region" in s)?.region?.label ?? ""))
    .replace("<!-- licenses -->", () => licenses().map((l) => `<details><summary>${escape(l.name)} ${l.version}</summary><pre>${escape(l.text)}</pre></details>`).join("\n      ")),
});
