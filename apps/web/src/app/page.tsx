"use client";

import { useEffect, useRef, useState } from "react";
import {
  CloudSun,
  History,
  MapPin,
  Send,
  Settings,
  ShieldCheck,
  Sparkles,
  Store,
  Truck,
  Users,
  Utensils,
  X,
} from "lucide-react";
import { apiFetch, createEvalSession, Diet, getStoredToken, UserProfile } from "@/lib/api";
import { CartSidebar } from "@/components/CartSidebar";
import { DishThumb } from "@/components/DishThumb";
import { OrderTracker } from "@/components/OrderTracker";
import { speakText, VoiceControls } from "@/components/VoiceControls";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];
const ALLERGENS = ["peanut", "dairy", "gluten", "soy", "egg", "shellfish", "tree_nut"];

interface ChatMsg {
  role: "user" | "assistant";
  content: string;
  tool_calls?: Array<{ tool: string; ok: boolean; duration_ms: number; summary: string }>;
}

const HINGLISH_PROMPTS = [
  "Mujhe 2 paneer rolls chahiye",
  "Budget 400 ke andar veg options dikhao",
  "Jain food available hai kya?",
  "Mera order kahan tak pahucha?",
  "Show spicy dishes under ₹300",
];

function renderFormattedText(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={i} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

const STARTER_CARDS = [
  { title: "Spicy veg under ₹300", subtitle: "Fast delivery • diet-safe", prompt: "order something spicy under 300" },
  { title: "Jain-friendly options", subtitle: "Zero onion/garlic dishes", prompt: "Jain food available hai kya?" },
  { title: "Biryani for two", subtitle: "Top-rated open spots", prompt: "chicken biryani for two" },
  { title: "Budget under ₹400", subtitle: "Hinglish quick search", prompt: "Budget 400 ke andar veg options dikhao" },
];

export default function HomePage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [tab, setTab] = useState<"chat" | "discover" | "orders">("chat");
  const [showPrefs, setShowPrefs] = useState(false);
  const [speakEnabled, setSpeakEnabled] = useState(false);

  // Commerce state
  const [restaurants, setRestaurants] = useState<any[]>([]);
  const [selectedMenu, setSelectedMenu] = useState<any | null>(null);
  const [cart, setCart] = useState<any>({ items: [], item_count: 0 });
  const [preview, setPreview] = useState<any | null>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [cuisineFilter, setCuisineFilter] = useState("");
  const [recs, setRecs] = useState<{ plan: any; recommendations: any[] } | null>(null);

  // Delivery location & optional profile state
  const [deliveryAddress, setDeliveryAddress] = useState("Bengaluru (Home)");
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [profileInfo, setProfileInfo] = useState({ name: "", email: "", phone: "" });

  // Chat state
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [conversations, setConversations] = useState<any[]>([]);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      role: "assistant",
      content:
        "Namaste! I'm Twiggy Genie — powered by a real authenticated MCP server. Ask in English, Hinglish, or Hindi, use the mic button, or browse restaurants.",
    },
  ]);
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  // Group share state
  const [groupLink, setGroupLink] = useState<string | null>(null);

  function notify(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  }

  async function refreshAll(token?: string | null) {
    const [restRes, cartRes, ordRes, convRes, recRes] = await Promise.all([
      apiFetch("/api/restaurants?limit=30", { token }).catch(() => ({ restaurants: [] })),
      apiFetch("/api/cart", { token }).catch(() => ({ cart: { items: [], item_count: 0 } })),
      apiFetch("/api/orders", { token }).catch(() => ({ orders: [] })),
      apiFetch("/api/conversations", { token }).catch(() => ({ conversations: [] })),
      apiFetch("/api/recommendations", { token }).catch(() => null),
    ]);
    setRestaurants(restRes.restaurants ?? []);
    setCart(cartRes.cart ?? { items: [], item_count: 0 });
    setOrders(ordRes.orders ?? []);
    setConversations(convRes.conversations ?? []);
    if (recRes) setRecs(recRes);
  }

  useEffect(() => {
    async function boot() {
      try {
        const existing = getStoredToken();
        if (existing) {
          const me = await apiFetch<{ user: UserProfile }>("/api/me", { token: existing });
          setUser(me.user);
          const savedAddr = window.localStorage.getItem("twiggy_delivery_address");
          setDeliveryAddress(savedAddr || `${me.user.city} (Home)`);
          const savedProfile = window.localStorage.getItem("twiggy_profile_info");
          if (savedProfile) {
            try {
              setProfileInfo(JSON.parse(savedProfile));
            } catch {
              // ignore malformed local profile
            }
          }
          await refreshAll(existing);
        } else {
          const session = await createEvalSession({
            diet: "veg",
            allergens: [],
            city: "Bengaluru",
            budget: 500,
          });
          setUser(session.user);
          setDeliveryAddress(`${session.user.city} (Home)`);
          await refreshAll(session.token);
        }
      } catch {
        const session = await createEvalSession({
          diet: "veg",
          allergens: [],
          city: "Bengaluru",
          budget: 500,
        });
        setUser(session.user);
        setDeliveryAddress(`${session.user.city} (Home)`);
        await refreshAll(session.token);
      } finally {
        setLoading(false);
      }
    }
    void boot();
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function sendChat(text?: string) {
    const msg = (text ?? input).trim();
    if (!msg || busy) return;
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: msg }]);
    setBusy(true);
    try {
      const res = await apiFetch("/api/chat", {
        method: "POST",
        body: JSON.stringify({ message: msg, conversation_id: conversationId }),
      });
      setConversationId(res.conversation_id);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: res.reply, tool_calls: res.tool_calls },
      ]);
      if (res.cart) setCart(res.cart);
      if (res.preview) setPreview(res.preview);
      if (res.flags?.placed_order) {
        setPreview(null);
        const ordRes = await apiFetch("/api/orders");
        setOrders(ordRes.orders ?? []);
      }
      speakText(res.reply, user?.language ?? "en", speakEnabled);
      const convRes = await apiFetch("/api/conversations").catch(() => ({ conversations: [] }));
      setConversations(convRes.conversations ?? []);
    } catch (err: any) {
      notify(err.message);
      setMessages((prev) => [
        ...prev,
        { role: "assistant", content: `Error: ${err.message}` },
      ]);
    } finally {
      setBusy(false);
    }
  }

  async function openMenu(restaurantId: string) {
    setBusy(true);
    try {
      const menu = await apiFetch(`/api/restaurants/${restaurantId}/menu?include_incompatible=true`);
      setSelectedMenu(menu);
      setTab("discover");
    } catch (err: any) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function addDish(dishId: string) {
    setBusy(true);
    setPreview(null);
    try {
      const res = await apiFetch("/api/cart/items", {
        method: "POST",
        body: JSON.stringify({ dish_id: dishId, quantity: 1 }),
      });
      setCart(res.cart);
      notify("Added to cart");
    } catch (err: any) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function updateQty(dishId: string, qty: number) {
    setBusy(true);
    setPreview(null);
    try {
      const res = await apiFetch(`/api/cart/items/${dishId}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity: qty }),
      });
      setCart(res.cart);
    } catch (err: any) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function clearCart() {
    setBusy(true);
    setPreview(null);
    try {
      const res = await apiFetch("/api/cart", { method: "DELETE" });
      setCart(res.cart);
    } catch (err: any) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function runPreview() {
    setBusy(true);
    try {
      const res = await apiFetch("/api/orders/preview", {
        method: "POST",
        body: JSON.stringify({ delivery_address: deliveryAddress.trim() || undefined }),
      });
      setPreview(res.preview);
    } catch (err: any) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmPlace(confirmationId: string, reconfirmedHighValue: boolean) {
    setBusy(true);
    try {
      const res = await apiFetch("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          confirmation_id: confirmationId,
          delivery_address: deliveryAddress.trim() || undefined,
          reconfirmed_high_value: reconfirmedHighValue,
        }),
      });
      setPreview(null);
      setCart({ items: [], item_count: 0 });
      notify(`Order ${res.order.id} placed!`);
      const ordRes = await apiFetch("/api/orders");
      setOrders(ordRes.orders ?? []);
      setTab("orders");
    } catch (err: any) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function createGroup(restaurantId: string) {
    setBusy(true);
    try {
      const res = await apiFetch("/api/groups", {
        method: "POST",
        body: JSON.stringify({ restaurant_id: restaurantId, display_name: "Organizer" }),
      });
      const url = `${window.location.origin}/group/${res.group.invite_token}`;
      setGroupLink(url);
      notify("Group invite link created!");
    } catch (err: any) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function savePreferences(patch: Partial<UserProfile>) {
    setBusy(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>("/api/me", {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      setUser(res.user);
      setShowPrefs(false);
      await refreshAll();
      notify("Preferences saved");
    } catch (err: any) {
      notify(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function searchCatalog() {
    const qs = new URLSearchParams();
    if (searchQuery) qs.set("query", searchQuery);
    if (cuisineFilter) qs.set("cuisine", cuisineFilter);
    const res = await apiFetch(`/api/restaurants?${qs.toString()}`);
    setRestaurants(res.restaurants ?? []);
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#faf8f5]">
        <div className="flex items-center gap-3 text-stone-600">
          <Sparkles className="h-5 w-5 animate-pulse text-brand-500" />
          <span className="font-medium">Warming up Twiggy Genie & MCP…</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#faf8f5]">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-stone-200/80 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-500 text-white shadow-sm">
              <Utensils className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight text-ink-900">Twiggy Genie</h1>
              <p className="text-[11px] text-stone-500">AI Food Ordering • Verified MCP</p>
            </div>
          </div>

          <nav className="flex items-center gap-1 rounded-xl bg-stone-100 p-1">
            {[
              { id: "chat", label: "Genie Chat", icon: Sparkles },
              { id: "discover", label: "Restaurants", icon: Store },
              { id: "orders", label: `Orders (${orders.length})`, icon: Truck },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id as any)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    tab === item.id
                      ? "bg-white text-ink-900 shadow-sm"
                      : "text-stone-600 hover:text-ink-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowLocationModal(true)}
              className="inline-flex max-w-[200px] items-center gap-1.5 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-medium text-stone-700 hover:border-brand-500/40 hover:bg-brand-50"
              title="Change delivery location"
            >
              <MapPin className="h-3.5 w-3.5 shrink-0 text-brand-500" />
              <span className="truncate">{deliveryAddress || user?.city}</span>
            </button>
            <span className="hidden items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-700 xl:inline-flex">
              {user?.diet}
              {user?.budget ? ` • ₹${user.budget}` : ""}
            </span>
            <select
              value={user?.language ?? "en"}
              onChange={(e) => void savePreferences({ language: e.target.value as any })}
              className="rounded-lg border border-stone-200 bg-white px-2 py-1.5 text-xs font-medium"
              aria-label="Language"
            >
              <option value="en">EN</option>
              <option value="hinglish">Hinglish</option>
              <option value="hi">हिंदी</option>
            </select>
            <button
              onClick={() => setShowPrefs(true)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white hover:bg-stone-50"
              aria-label="Preferences"
            >
              <Settings className="h-4 w-4 text-stone-600" />
            </button>
          </div>
        </div>
      </header>

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 rounded-xl bg-ink-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg">
          {toast}
        </div>
      )}

      {/* Group invite banner */}
      {groupLink && (
        <div className="mx-auto mt-3 max-w-7xl px-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-500/30 bg-brand-50 px-4 py-2.5 text-xs">
            <div className="flex items-center gap-2 font-medium text-brand-700">
              <Users className="h-4 w-4" />
              <span>Shareable Group Cart:</span>
              <a href={groupLink} className="underline">{groupLink}</a>
            </div>
            <button onClick={() => setGroupLink(null)} className="text-brand-600">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Contextual Time/Weather Banner (B4) — compact for laptop screens */}
      {recs?.recommendations?.length ? (
        <section className="mx-auto mt-2 max-w-7xl px-4">
          <div className="rounded-xl border border-stone-200 bg-white px-3 py-2 shadow-sm">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 text-[11px] font-semibold text-ink-900">
                <CloudSun className="h-3.5 w-3.5 shrink-0 text-brand-500" />
                <span className="shrink-0">{recs.plan.time_label} Picks</span>
                <span className="truncate font-normal text-stone-500">— {recs.plan.reason}</span>
              </div>
              <span className="shrink-0 rounded-full bg-stone-100 px-2 py-0.5 text-[10px] text-stone-500">
                {recs.plan.weather.source}
              </span>
            </div>
            <div className="flex gap-2 overflow-x-auto scrollbar-thin pb-0.5">
              {recs.recommendations.slice(0, 5).map((r) => (
                <div
                  key={r.suggestion_key}
                  className="flex min-w-[205px] items-center justify-between gap-2 rounded-lg border border-stone-100 bg-stone-50 px-2 py-1.5"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <DishThumb name={r.name} cuisine={r.restaurant_cuisine} vegType={r.veg_type} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-semibold text-ink-900">{r.name}</p>
                      <p className="truncate text-[10px] text-stone-500">₹{r.price} • {r.restaurant_name}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      onClick={() => addDish(r.id)}
                      className="rounded-md bg-brand-500 px-2 py-1 text-[10px] font-semibold text-white hover:bg-brand-600"
                    >
                      Add
                    </button>
                    <button
                      onClick={async () => {
                        await apiFetch("/api/recommendations/dismiss", {
                          method: "POST",
                          body: JSON.stringify({ suggestion_key: r.suggestion_key }),
                        });
                        setRecs((prev) =>
                          prev
                            ? { ...prev, recommendations: prev.recommendations.filter((x) => x.suggestion_key !== r.suggestion_key) }
                            : null
                        );
                      }}
                      className="text-stone-400 hover:text-stone-600"
                      aria-label="Dismiss suggestion"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {/* Main Layout */}
      <main className="mx-auto grid max-w-7xl grid-cols-1 gap-4 px-4 py-3 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          {/* CHAT TAB */}
          {tab === "chat" && (
            <div className="flex h-[calc(100vh-190px)] min-h-[360px] max-h-[500px] flex-col rounded-2xl border border-stone-200 bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-brand-500" />
                  <span className="text-sm font-semibold">Genie Assistant</span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    <ShieldCheck className="h-3 w-3" /> MCP Secured
                  </span>
                </div>
                {conversations.length > 0 && (
                  <button
                    onClick={async () => {
                      const c = conversations[0];
                      const data = await apiFetch(`/api/conversations/${c.id}`);
                      setConversationId(c.id);
                      setMessages(data.messages);
                    }}
                    className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-ink-900"
                  >
                    <History className="h-3.5 w-3.5" /> Last chat
                  </button>
                )}
              </div>

              {/* Messages */}
              <div className="flex-1 space-y-3 overflow-y-auto scrollbar-thin p-4">
                {messages.map((m, idx) => (
                  <div
                    key={idx}
                    className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                        m.role === "user"
                          ? "bg-ink-900 text-white"
                          : "border border-stone-200 bg-stone-50 text-ink-900"
                      }`}
                    >
                      {renderFormattedText(m.content)}
                    </div>
                    {m.tool_calls && m.tool_calls.length > 0 && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {m.tool_calls.map((tc, i) => (
                          <span
                            key={i}
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                              tc.ok ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
                            }`}
                          >
                            MCP: {tc.tool} ({tc.duration_ms}ms)
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {messages.length === 1 && !busy && (
                  <div className="pt-2">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                      Quick Start — tap any prompt
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {STARTER_CARDS.map((card) => (
                        <button
                          key={card.title}
                          type="button"
                          onClick={() => void sendChat(card.prompt)}
                          className="rounded-xl border border-stone-200 bg-stone-50/60 p-3 text-left transition hover:border-brand-500/40 hover:bg-brand-50"
                        >
                          <p className="text-xs font-semibold text-ink-900">{card.title}</p>
                          <p className="mt-0.5 text-[11px] text-stone-500">{card.subtitle}</p>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {busy && (
                  <div className="text-xs text-stone-400">Genie is calling MCP tools…</div>
                )}
                <div ref={endRef} />
              </div>

              {/* Quick Hinglish chips */}
              <div className="flex gap-1.5 overflow-x-auto border-t border-stone-100 px-3 py-2 scrollbar-thin">
                {HINGLISH_PROMPTS.map((chip) => (
                  <button
                    key={chip}
                    onClick={() => void sendChat(chip)}
                    className="whitespace-nowrap rounded-full border border-stone-200 bg-stone-50 px-3 py-1 text-xs text-stone-700 hover:border-brand-500/40 hover:bg-brand-50"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              {/* Composer + Voice */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendChat();
                }}
                className="flex items-center gap-2 border-t border-stone-100 p-3"
              >
                <VoiceControls
                  language={user?.language ?? "en"}
                  onTranscript={(txt) => setInput(txt)}
                  speakEnabled={speakEnabled}
                  onToggleSpeak={() => setSpeakEnabled((v) => !v)}
                />
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Order in English, Hinglish, or Hindi… (e.g. Mujhe 2 paneer rolls chahiye)"
                  className="h-10 flex-1 rounded-xl border border-stone-200 px-3.5 text-sm outline-none focus:border-brand-500"
                />
                <button
                  type="submit"
                  disabled={busy || !input.trim()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white transition hover:bg-brand-600 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  <span className="hidden sm:inline">Send</span>
                </button>
              </form>
            </div>
          )}

          {/* DISCOVER TAB */}
          {tab === "discover" && (
            <div className="space-y-4">
              {selectedMenu ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-stone-200 bg-white p-4">
                    <div>
                      <button
                        onClick={() => setSelectedMenu(null)}
                        className="mb-1 text-xs font-medium text-brand-600 hover:underline"
                      >
                        ← Back to restaurants
                      </button>
                      <h2 className="text-lg font-bold text-ink-900">
                        {selectedMenu.restaurant.name}{" "}
                        <span className="text-xs font-normal text-stone-500">
                          ({selectedMenu.restaurant.id})
                        </span>
                      </h2>
                      <p className="text-xs text-stone-500">
                        {selectedMenu.restaurant.cuisine} • ⭐ {selectedMenu.restaurant.rating} • ~
                        {selectedMenu.restaurant.estimated_eta_minutes} mins •{" "}
                        {selectedMenu.restaurant.is_open ? "Open" : "Closed"}
                      </p>
                      <p className="mt-1 text-xs text-stone-600">{selectedMenu.restaurant.description}</p>
                    </div>
                    {selectedMenu.restaurant.is_open && (
                      <button
                        onClick={() => void createGroup(selectedMenu.restaurant.id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-brand-500/40 bg-brand-50 px-3.5 py-2 text-xs font-semibold text-brand-700 hover:bg-brand-100"
                      >
                        <Users className="h-4 w-4" /> Start Group Order
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {selectedMenu.dishes.map((dish: any) => {
                      const allowed = dish.diet_compatible && dish.allergen_safe && selectedMenu.restaurant.is_open;
                      return (
                        <div
                          key={dish.id}
                          className={`flex flex-col justify-between rounded-2xl border bg-white p-4 ${
                            allowed ? "border-stone-200" : "border-stone-200 bg-stone-50 opacity-70"
                          }`}
                        >
                          <div className="flex gap-3">
                            <DishThumb
                              name={dish.name}
                              cuisine={selectedMenu.restaurant.cuisine}
                              vegType={dish.veg_type}
                              size="md"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <h3 className="text-sm font-semibold text-ink-900">{dish.name}</h3>
                                <span
                                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                    dish.veg_type === "veg"
                                      ? "bg-emerald-50 text-emerald-700"
                                      : dish.veg_type === "egg"
                                      ? "bg-amber-50 text-amber-700"
                                      : "bg-red-50 text-red-700"
                                  }`}
                                >
                                  {dish.veg_type}
                                  {dish.jain_friendly ? " • Jain" : ""}
                                </span>
                              </div>
                              <p className="mt-1 text-xs text-stone-500">
                                Spice {dish.spice_level}/5 • {dish.prep_minutes}m prep • ⭐ {dish.rating}
                              </p>
                              {dish.allergens?.length > 0 && (
                                <p className="mt-1 text-[11px] text-amber-700">
                                  Allergens: {dish.allergens.join(", ")}
                                </p>
                              )}
                              {dish.safety_notes?.length > 0 && (
                                <p className="mt-1 text-[11px] font-medium text-red-600">
                                  {dish.safety_notes[0]}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="mt-3 flex items-center justify-between">
                            <span className="text-sm font-bold text-ink-900">₹{dish.price}</span>
                            <button
                              disabled={!allowed || busy}
                              onClick={() => void addDish(dish.id)}
                              className="rounded-xl bg-brand-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-brand-600 disabled:bg-stone-300"
                            >
                              {allowed ? "Add" : "Blocked"}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search restaurants or dishes…"
                      className="h-10 flex-1 rounded-xl border border-stone-200 bg-white px-3.5 text-sm outline-none focus:border-brand-500"
                    />
                    <select
                      value={cuisineFilter}
                      onChange={(e) => setCuisineFilter(e.target.value)}
                      className="h-10 rounded-xl border border-stone-200 bg-white px-3 text-sm"
                    >
                      <option value="">All cuisines</option>
                      {["South Indian", "North Indian", "Chinese", "Biryani", "Street Food", "Desserts", "Healthy", "Seafood"].map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <button
                      onClick={() => void searchCatalog()}
                      className="h-10 rounded-xl bg-ink-900 px-4 text-sm font-semibold text-white hover:bg-ink-700"
                    >
                      Search
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {restaurants.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-4 shadow-sm transition hover:border-brand-500/40"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="font-semibold text-ink-900">{r.name}</h3>
                            <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                              ⭐ {r.rating}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-stone-500">
                            {r.cuisine} • {r.city} • ~{r.estimated_eta_minutes} mins ({r.distance_km} km)
                          </p>
                          <p className="mt-1.5 line-clamp-2 text-xs text-stone-600">{r.description}</p>
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-stone-500">
                            {r.matching_dishes} safe dishes
                          </span>
                          <div className="flex gap-1.5">
                            <button
                              onClick={() => void createGroup(r.id)}
                              className="rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50"
                            >
                              Group
                            </button>
                            <button
                              onClick={() => void openMenu(r.id)}
                              className="rounded-lg bg-ink-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-ink-700"
                            >
                              View Menu
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {/* ORDERS TAB */}
          {tab === "orders" && (
            <OrderTracker
              orders={orders}
              onAdvance={async (orderId, status) => {
                try {
                  await apiFetch(`/api/orders/${orderId}/advance`, {
                    method: "POST",
                    body: JSON.stringify({ status }),
                  });
                  const ordRes = await apiFetch("/api/orders");
                  setOrders(ordRes.orders ?? []);
                  notify(`Status updated to ${status}`);
                } catch (err: any) {
                  notify(err.message);
                }
              }}
              onCancel={async (orderId) => {
                try {
                  await apiFetch(`/api/orders/${orderId}/cancel`, { method: "POST", body: JSON.stringify({}) });
                  const ordRes = await apiFetch("/api/orders");
                  setOrders(ordRes.orders ?? []);
                  notify("Order cancelled");
                } catch (err: any) {
                  notify(err.message);
                }
              }}
            />
          )}
        </div>

        {/* Cart Sidebar */}
        <div className="lg:sticky lg:top-16 lg:self-start">
          <CartSidebar
            cart={cart}
            preview={preview}
            busy={busy}
            deliveryAddress={deliveryAddress}
            onChangeAddress={(addr) => {
              setDeliveryAddress(addr);
              if (typeof window !== "undefined") {
                window.localStorage.setItem("twiggy_delivery_address", addr);
              }
            }}
            onUpdateQty={updateQty}
            onClear={clearCart}
            onPreview={runPreview}
            onConfirmPlace={confirmPlace}
          />
        </div>
      </main>

      {/* Delivery Location Modal */}
      {showLocationModal && user && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-ink-900">
                <MapPin className="h-4 w-4 text-brand-500" />
                <span>Set Delivery Location</span>
              </div>
              <button onClick={() => setShowLocationModal(false)}>
                <X className="h-4 w-4 text-stone-500" />
              </button>
            </div>
            <div className="space-y-3 text-sm">
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">City</label>
                <div className="grid grid-cols-3 gap-1.5">
                  {CITIES.map((c) => (
                    <button
                      key={c}
                      onClick={() => {
                        setUser({ ...user, city: c });
                        setDeliveryAddress(`${c} (Home)`);
                      }}
                      className={`rounded-lg border py-1.5 text-xs font-semibold ${
                        user.city === c
                          ? "border-brand-500 bg-brand-50 text-brand-700"
                          : "border-stone-200 text-stone-600 hover:bg-stone-50"
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">
                  Full Delivery Address (Flat / Street / Landmark)
                </label>
                <input
                  value={deliveryAddress}
                  onChange={(e) => setDeliveryAddress(e.target.value)}
                  placeholder="e.g. 42 MG Road, Indiranagar, Bengaluru"
                  className="h-10 w-full rounded-xl border border-stone-200 px-3 text-xs outline-none focus:border-brand-500"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  if (!navigator.geolocation) {
                    notify("GPS not supported in this browser.");
                    return;
                  }
                  navigator.geolocation.getCurrentPosition(
                    (pos) => {
                      const coords = `${user.city} (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)})`;
                      setDeliveryAddress(coords);
                      notify("GPS location captured!");
                    },
                    () => notify("Location permission denied.")
                  );
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-stone-200 py-2 text-xs font-semibold text-stone-700 hover:bg-stone-50"
              >
                <MapPin className="h-3.5 w-3.5 text-brand-500" /> Use Current GPS Location
              </button>
              <button
                onClick={() => {
                  if (typeof window !== "undefined") {
                    window.localStorage.setItem("twiggy_delivery_address", deliveryAddress);
                  }
                  setShowLocationModal(false);
                  void savePreferences({ city: user.city });
                }}
                className="w-full rounded-xl bg-brand-500 py-2.5 text-sm font-semibold text-white hover:bg-brand-600"
              >
                Save Delivery Location
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Preferences Modal */}
      {showPrefs && user && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-bold">Dietary & Delivery Preferences</h2>
              <button onClick={() => setShowPrefs(false)}>
                <X className="h-4 w-4 text-stone-500" />
              </button>
            </div>
            <div className="space-y-3.5 text-sm">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">Name (optional)</label>
                  <input
                    value={profileInfo.name}
                    onChange={(e) => setProfileInfo({ ...profileInfo, name: e.target.value })}
                    placeholder="Your name"
                    className="h-9 w-full rounded-lg border border-stone-200 px-2.5 text-xs outline-none focus:border-brand-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">Phone (optional)</label>
                  <input
                    value={profileInfo.phone}
                    onChange={(e) => setProfileInfo({ ...profileInfo, phone: e.target.value })}
                    placeholder="+91 98XXXXXXXX"
                    className="h-9 w-full rounded-lg border border-stone-200 px-2.5 text-xs outline-none focus:border-brand-500"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">Email (optional)</label>
                  <input
                    type="email"
                    value={profileInfo.email}
                    onChange={(e) => setProfileInfo({ ...profileInfo, email: e.target.value })}
                    placeholder="you@example.com"
                    className="h-9 w-full rounded-lg border border-stone-200 px-2.5 text-xs outline-none focus:border-brand-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">Default Address</label>
                  <input
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="Flat / Street / Landmark"
                    className="h-9 w-full rounded-lg border border-stone-200 px-2.5 text-xs outline-none focus:border-brand-500"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">Diet</label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(["veg", "jain", "eggetarian", "nonveg"] as Diet[]).map((d) => (
                    <button
                      key={d}
                      onClick={() => setUser({ ...user, diet: d })}
                      className={`rounded-lg border py-2 text-xs font-semibold capitalize ${
                        user.diet === d
                          ? "border-brand-500 bg-brand-50 text-brand-700"
                          : "border-stone-200 text-stone-600"
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-stone-600">Allergens</label>
                <div className="flex flex-wrap gap-1.5">
                  {ALLERGENS.map((a) => {
                    const active = user.allergens.includes(a);
                    return (
                      <button
                        key={a}
                        onClick={() =>
                          setUser({
                            ...user,
                            allergens: active
                              ? user.allergens.filter((x) => x !== a)
                              : [...user.allergens, a],
                          })
                        }
                        className={`rounded-full border px-3 py-1 text-xs font-medium ${
                          active ? "border-red-400 bg-red-50 text-red-700" : "border-stone-200 text-stone-600"
                        }`}
                      >
                        {a}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">City</label>
                  <select
                    value={user.city}
                    onChange={(e) => setUser({ ...user, city: e.target.value })}
                    className="h-9 w-full rounded-lg border border-stone-200 px-2 text-xs"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-stone-600">Budget (₹)</label>
                  <input
                    type="number"
                    value={user.budget ?? ""}
                    onChange={(e) =>
                      setUser({ ...user, budget: e.target.value ? Number(e.target.value) : null })
                    }
                    className="h-9 w-full rounded-lg border border-stone-200 px-2 text-xs"
                  />
                </div>
              </div>
              <button
                onClick={() => {
                  if (typeof window !== "undefined") {
                    window.localStorage.setItem("twiggy_profile_info", JSON.stringify(profileInfo));
                    window.localStorage.setItem("twiggy_delivery_address", deliveryAddress);
                  }
                  void savePreferences({
                    diet: user.diet,
                    allergens: user.allergens,
                    city: user.city,
                    budget: user.budget,
                  });
                }}
                className="w-full rounded-xl bg-brand-500 py-2.5 text-sm font-semibold text-white hover:bg-brand-600"
              >
                Save & Refresh Catalog
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
