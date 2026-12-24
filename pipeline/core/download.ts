import { spawn } from "node:child_process";
import { createWriteStream, existsSync } from "node:fs";
import { mkdir, readFile, rename } from "node:fs/promises";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

// Sent with every request.
const HEADERS = { "User-Agent": "data-pipeline/0.1" };

async function open(url: string): Promise<Readable> {
  console.log(`  fetching ${url}`);
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok || !res.body) throw new Error(`${res.status} ${res.statusText}: ${url}`);
  return Readable.fromWeb(res.body as import("node:stream/web").ReadableStream);
}

/** Save through a temporary file so an interrupted run never leaves a partial download behind. */
async function save(source: Readable, dest: string): Promise<string> {
  await mkdir(dirname(dest), { recursive: true });
  const tmp = `${dest}.partial`;
  await pipeline(source, createWriteStream(tmp));
  await rename(tmp, dest);
  return dest;
}

export async function download(url: string, dest: string, force = false): Promise<string> {
  if (existsSync(dest) && !force) return dest;
  return save(await open(url), dest);
}

/** Copy one file out of a zip. */
export async function unzip(zip: string, file: string, dest: string, force = false): Promise<string> {
  if (existsSync(dest) && !force) return dest;
  const child = spawn("unzip", ["-p", zip, file], { stdio: ["ignore", "pipe", "inherit"] });
  const done = new Promise<void>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`could not read ${file} from ${zip}`))));
  });
  const tmp = `${dest}.unzipping`;
  await Promise.all([pipeline(child.stdout, createWriteStream(tmp)), done]);
  await rename(tmp, dest);
  return dest;
}

/**
 * Fetch JSON and cache it. The response must parse before it is saved, so an error page is never cached.
 * Secret parameters are added after logging and kept out of error messages.
 */
export async function downloadJson(url: string, dest: string, opts: { force?: boolean; secrets?: Record<string, string>; post?: unknown } = {}): Promise<unknown> {
  if (existsSync(dest) && !opts.force) return JSON.parse(await readFile(dest, "utf8"));
  console.log(`  fetching ${url}`);
  const full = new URL(url);
  for (const [name, value] of Object.entries(opts.secrets ?? {})) full.searchParams.set(name, value);
  const res = await fetch(full, opts.post === undefined
    ? { headers: HEADERS }
    : { method: "POST", headers: { ...HEADERS, "Content-Type": "application/json" }, body: JSON.stringify(opts.post) }).catch(() => {
    throw new Error(`could not reach ${url}`);
  });
  const text = await res.text();
  let data: unknown;
  try {
    if (!res.ok) throw new Error();
    data = JSON.parse(text);
  } catch {
    throw new Error(`expected JSON but got status ${res.status} from ${url}${opts.secrets ? " (is the API key valid?)" : ""}`);
  }
  await save(Readable.from([text]), dest);
  return data;
}
