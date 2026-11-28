/**
 * Turns a database error into something the admin can act on. The usual cause after an update is
 * a SQL file that hasn't been run in Supabase yet, so the table or storage bucket is missing.
 */
export function isMissingSetup(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e);
  return /schema cache|does not exist|bucket not found|PGRST205|42P01/i.test(msg);
}

export function setupMessage(e: unknown, sqlFile: string): string {
  if (isMissingSetup(e)) return `The database isn't set up for this yet. Run supabase/${sqlFile} in Supabase (SQL Editor), then try again.`;
  const msg = e instanceof Error ? e.message : String(e);
  return `Something went wrong: ${msg}`;
}
