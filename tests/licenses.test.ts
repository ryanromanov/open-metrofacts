import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { licenses } from "../site/licenses.ts";

test("every package the site imports has its license on the licenses page", () => {
  const shipped = licenses();
  const code = readdirSync("site/src").map((f) => readFileSync(`site/src/${f}`, "utf8")).join("\n");
  const imported = [...code.matchAll(/(?:from|import) "((?:@[^/"]+\/)?[^./"][^/"]*)/g)].map((m) => m[1]!);
  assert.ok(imported.includes("maplibre-gl"));
  for (const name of imported) assert.ok(shipped.some((l) => l.name === name), name);
  for (const l of shipped) assert.match(l.text, /copyright|\(c\)/i, l.name);
});
