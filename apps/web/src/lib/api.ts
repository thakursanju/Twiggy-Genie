export const API_URL =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "http://localhost:4000";

export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";

export interface UserProfile {
  id: string;
  diet: Diet;
  allergens: string[];
  city: string;
  budget: number | null;
  language: "en" | "hinglish" | "hi";
}

const TOKEN_KEY = "twiggy_genie_token";
const PREFS_KEY = "twiggy_genie_prefs";

let inflightRefresh: Promise<string> | null = null;

export function getStoredToken(): string | null {
  if (typeof window === "undefined") return null;
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(TOKEN_KEY, token);
}

function savePrefs(prefs: { diet: Diet; allergens: string[]; city: string; budget?: number | null }) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(
    PREFS_KEY,
    JSON.stringify({
      diet: prefs.diet,
      allergens: prefs.allergens ?? [],
      city: prefs.city ?? "Bengaluru",
      budget: prefs.budget ?? undefined,
    })
  );
}

function loadPrefs(): { diet: Diet; allergens: string[]; city: string; budget?: number } {
  const fallback = { diet: "veg" as Diet, allergens: [], city: "Bengaluru", budget: 500 };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      diet: parsed.diet ?? "veg",
      allergens: Array.isArray(parsed.allergens) ? parsed.allergens : [],
      city: parsed.city ?? "Bengaluru",
      budget: typeof parsed.budget === "number" ? parsed.budget : undefined,
    };
  } catch {
    return fallback;
  }
}

async function refreshSessionToken(): Promise<string> {
  if (!inflightRefresh) {
    inflightRefresh = createEvalSession(loadPrefs())
      .then((res) => res.token)
      .finally(() => {
        inflightRefresh = null;
      });
  }
  return inflightRefresh;
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit & { token?: string | null; _retried?: boolean } = {}
): Promise<T> {
  const token = options.token === null ? null : options.token ?? getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));

  // Seamlessly mint a fresh token and retry once if Render restarted and invalidated the stored token
  const canAutoRefresh =
    typeof window !== "undefined" &&
    res.status === 401 &&
    !options._retried &&
    options.token !== null &&
    !path.startsWith("/api/eval/token") &&
    !path.startsWith("/api/auth/login") &&
    !path.startsWith("/api/auth/signup");

  if (canAutoRefresh) {
    const freshToken = await refreshSessionToken();
    return apiFetch<T>(path, { ...options, token: freshToken, _retried: true });
  }

  if (!res.ok) {
    const msg = data?.error?.message ?? `Request failed (${res.status})`;
    const err = new Error(msg) as Error & { code?: string; status?: number };
    err.code = data?.error?.code;
    err.status = res.status;
    throw err;
  }

  // Keep saved preferences in sync after updates
  if (path === "/api/me" && options.method === "PATCH" && data?.user) {
    savePrefs(data.user);
  }
  return data as T;
}

export async function createEvalSession(prefs: {
  diet: Diet;
  allergens: string[];
  city: string;
  budget?: number;
}): Promise<{ token: string; user: UserProfile }> {
  const data = await apiFetch<{ token: string; user: UserProfile }>("/api/eval/token", {
    method: "POST",
    body: JSON.stringify(prefs),
    token: null,
  });
  setStoredToken(data.token);
  savePrefs(prefs);
  return data;
}
