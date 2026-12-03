import { createClient } from "@supabase/supabase-js";

const getEnv = (key) => {
  if (
    typeof globalThis !== "undefined" &&
    globalThis.process &&
    globalThis.process.env &&
    globalThis.process.env[key]
  ) {
    return String(globalThis.process.env[key]).trim();
  }
  if (
    typeof import.meta !== "undefined" &&
    import.meta.env &&
    import.meta.env[key]
  ) {
    return String(import.meta.env[key]).trim();
  }
  return "";
};

const rawUrl = getEnv("VITE_SUPABASE_URL");
const rawKey =
  getEnv("VITE_SUPABASE_PUBLISHABLE_KEY") || getEnv("VITE_SUPABASE_ANON_KEY");

/**
 * Validates public Supabase configuration.
 * Rejects empty values, placeholders, non-http/https schemes, and malformed URLs
 * before passing to createClient to prevent uncaught module-load exceptions.
 */
function validateConfig(url, key) {
  if (!url || !key) {
    return { valid: false, error: "Missing Supabase configuration values." };
  }
  if (url.includes("YOUR_PROJECT_REF") || url.includes("your-project-ref")) {
    return {
      valid: false,
      error: "Supabase URL contains an unconfigured placeholder reference.",
    };
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return {
        valid: false,
        error: "Supabase URL must use an http or https protocol.",
      };
    }
  } catch {
    return {
      valid: false,
      error: "Supabase URL is malformed or invalid.",
    };
  }
  return { valid: true, error: null };
}

const validation = validateConfig(rawUrl, rawKey);

let clientInstance = null;
let clientError = validation.error;

if (validation.valid) {
  try {
    clientInstance = createClient(rawUrl, rawKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: "pkce",
      },
    });
  } catch (err) {
    clientInstance = null;
    clientError = err?.message || "Failed to initialize Supabase client.";
  }
}

// Allow overriding client in offline integration tests
let overrideClient = null;

export function getEffectiveSupabaseClient() {
  if (overrideClient !== null) return overrideClient;
  return clientInstance;
}

export let isLiveSupabase = Boolean(clientInstance);
export const supabaseConfigError = clientError;

export function setSupabaseClientForTesting(mockClient) {
  overrideClient = mockClient;
  isLiveSupabase = Boolean(mockClient || clientInstance);
}

// Export proxy/getter so testing override works seamlessly across all modules
export const supabase = new Proxy(
  {},
  {
    get(_target, prop) {
      const active = getEffectiveSupabaseClient();
      if (!active) return undefined;
      const val = active[prop];
      if (typeof val === "function") {
        return val.bind(active);
      }
      return val;
    },
  },
);

/**
 * Non-React access token getter for the shared API transport.
 * Reads the latest valid token directly from the Supabase client.
 */
export async function getAccessToken() {
  const active = getEffectiveSupabaseClient();
  if (!active) return null;
  try {
    const {
      data: { session },
    } = await active.auth.getSession();
    return session?.access_token || null;
  } catch (err) {
    console.warn("Unable to retrieve access token:", err);
    return null;
  }
}

/**
 * Non-React session getter for initialization and recovery helpers.
 */
export async function getAuthSession() {
  const active = getEffectiveSupabaseClient();
  if (!active) return null;
  try {
    const {
      data: { session },
    } = await active.auth.getSession();
    return session || null;
  } catch (err) {
    console.warn("Unable to retrieve auth session:", err);
    return null;
  }
}
