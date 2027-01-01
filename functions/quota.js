// Counts one AI request against the user's daily limit (supabase/migrations/006_ai_usage.sql).
// Returns "ok", "exceeded" or "unavailable".
export async function consumeDailyAiQuota(supabaseUrl, anonKey, accessToken) {
  try {
    const res = await fetch(`${supabaseUrl}/rest/v1/rpc/consume_ai_quota`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: anonKey,
        "Content-Type": "application/json"
      },
      body: "{}",
      signal: AbortSignal.timeout(5000)
    });
    // Migration 006 not run yet: keep AI working, but say so in the logs.
    if (res.status === 404) {
      console.warn(JSON.stringify({ level: "warn", event: "ai_quota_not_installed" }));
      return "ok";
    }
    if (!res.ok) return "unavailable";
    return (await res.json()) === false ? "exceeded" : "ok";
  } catch {
    return "unavailable";
  }
}
