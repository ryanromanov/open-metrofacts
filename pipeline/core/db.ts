import { DuckDBInstance, type DuckDBConnection } from "@duckdb/node-api";

/** In-memory database with the spatial and Excel extensions (downloaded and cached on first use). */
export async function openDb(): Promise<DuckDBConnection> {
  const db = await (await DuckDBInstance.create()).connect();
  await db.run("INSTALL spatial; LOAD spatial; INSTALL excel; LOAD excel;");
  return db;
}

export async function rows<T>(db: DuckDBConnection, sql: string): Promise<T[]> {
  return (await db.runAndReadAll(sql)).getRowObjectsJS() as T[];
}

/** Quote a string as a SQL literal. */
export const lit = (s: string): string => `'${s.replaceAll("'", "''")}'`;

const MAX_SHEET_ROWS = 400_000;

export interface SheetOptions {
  /** The first sheet if omitted. */
  sheet?: string;
  /** Last column to read, such as "CZ". */
  lastColumn?: string;
}

/** Rows of text, with blank rows dropped. */
export async function readSheet(db: DuckDBConnection, path: string, { sheet, lastColumn = "Z" }: SheetOptions = {}): Promise<(string | null)[][]> {
  const found = await rows<Record<string, string | null>>(db, `
    SELECT * FROM read_xlsx(${lit(path)}, ${sheet ? `sheet = ${lit(sheet)}, ` : ""}header = false, all_varchar = true, stop_at_empty = false, range = 'A1:${lastColumn}${MAX_SHEET_ROWS}')
    WHERE COALESCE(A, B, C) IS NOT NULL`);
  if (found.length >= MAX_SHEET_ROWS - 1) throw new Error(`${path} has more rows than readSheet handles`);
  return found.map((r) => Object.values(r));
}
