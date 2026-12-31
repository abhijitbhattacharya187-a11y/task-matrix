// Build-time helper for Cloudflare Pages or CI:
// Reads SUPABASE_URL, SUPABASE_ANON_KEY, GOOGLE_CLIENT_ID from environment variables
// (or a local .env file) and generates config.js without committing keys to Git.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, "..", ".env");

if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && !process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
    }
  }
}

const out = `// Auto-generated public runtime configuration (NO secrets or service_role keys!)
window.TASK_MATRIX_CONFIG = {
  supabaseUrl: ${JSON.stringify(process.env.SUPABASE_URL || "")},
  supabaseAnonKey: ${JSON.stringify(process.env.SUPABASE_ANON_KEY || "")},
  googleClientId: ${JSON.stringify(process.env.GOOGLE_CLIENT_ID || "")}
};
`;

const target = path.resolve(__dirname, "..", "config.js");
fs.writeFileSync(target, out, "utf8");
console.log("Generated", target);
