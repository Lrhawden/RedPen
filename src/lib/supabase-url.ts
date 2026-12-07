// The Supabase project address as the client libraries want it: scheme and host only.
// The dashboard shows the Data API address with /rest/v1/ on the end, and a copy of that
// put in VITE_SUPABASE_URL or SUPABASE_URL sends every request to a path Supabase rejects
// ("Invalid path specified in request URL"), so anything after the host is dropped.
export function supabaseOrigin(value: string): string;
export function supabaseOrigin(value: string | undefined): string | undefined;
export function supabaseOrigin(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return trimmed || undefined;
  try {
    return new URL(trimmed).origin;
  } catch {
    return trimmed.replace(/\/+$/, '');
  }
}
