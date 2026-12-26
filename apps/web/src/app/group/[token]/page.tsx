"use client";

import { use, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Lock, ShieldCheck, Trash2, Users } from "lucide-react";
import { apiFetch, createEvalSession, getStoredToken } from "@/lib/api";
import { DishThumb } from "@/components/DishThumb";

export default function GroupOrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [group, setGroup] = useState<any | null>(null);
  const [menu, setMenu] = useState<any | null>(null);
  const [preview, setPreview] = useState<any | null>(null);
  const [displayName, setDisplayName] = useState("Friend");
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function ensureSession() {
    if (!getStoredToken()) {
      await createEvalSession({ diet: "nonveg", allergens: [], city: "Bengaluru" });
    }
  }

  async function join() {
    setBusy(true);
    setError(null);
    try {
      await ensureSession();
      const res = await apiFetch("/api/groups/join", {
        method: "POST",
        body: JSON.stringify({ invite_token: token, display_name: displayName }),
      });
      setGroup(res.group);
      setJoined(true);
      const m = await apiFetch(`/api/restaurants/${res.group.restaurant_id}/menu`);
      setMenu(m);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void (async () => {
      if (getStoredToken()) {
        try {
          const res = await apiFetch("/api/groups/join", {
            method: "POST",
            body: JSON.stringify({ invite_token: token }),
          });
          setGroup(res.group);
          setJoined(true);
          const m = await apiFetch(`/api/restaurants/${res.group.restaurant_id}/menu`);
          setMenu(m);
        } catch {
          // Let user enter name manually
        }
      }
    })();
  }, [token]);

  return (
    <main className="mx-auto max-w-5xl px-4 py-6">
      <Link href="/" className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 hover:text-ink-900">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Twiggy Genie
      </Link>

      {error && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {!joined ? (
        <div className="mx-auto max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2 text-lg font-bold text-ink-900">
            <Users className="h-5 w-5 text-brand-500" />
            <span>Join Group Order</span>
          </div>
          <p className="mt-1 text-xs text-stone-500">
            Add your own dishes to the shared cart. Each participant&apos;s items and subtotals are tracked separately.
          </p>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Your display name"
            className="mt-4 h-10 w-full rounded-xl border border-stone-200 px-3 text-sm"
          />
          <button
            onClick={() => void join()}
            disabled={busy}
            className="mt-3 w-full rounded-xl bg-brand-500 py-2.5 text-sm font-semibold text-white hover:bg-brand-600"
          >
            Join Shared Cart
          </button>
        </div>
      ) : group ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_340px]">
          <section className="space-y-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-lg font-bold text-ink-900">{group.name}</h1>
                  <p className="text-xs text-stone-500">
                    {group.restaurant_name} • Status: <span className="font-semibold">{group.status}</span>
                  </p>
                </div>
                <span className="rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
                  {group.members.filter((m: any) => m.active).length} participants
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(menu?.dishes ?? []).map((dish: any) => (
                <div key={dish.id} className="flex flex-col justify-between rounded-2xl border border-stone-200 bg-white p-3.5">
                  <div className="flex items-center gap-3">
                    <DishThumb name={dish.name} vegType={dish.veg_type} size="sm" />
                    <div>
                      <h3 className="text-sm font-semibold text-ink-900">{dish.name}</h3>
                      <p className="text-xs text-stone-500">
                        {dish.veg_type} • ₹{dish.price}
                      </p>
                    </div>
                  </div>
                  <button
                    disabled={group.status !== "OPEN" || busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        const res = await apiFetch(`/api/groups/${group.id}/items`, {
                          method: "POST",
                          body: JSON.stringify({ dish_id: dish.id, quantity: 1 }),
                        });
                        setGroup(res.group);
                      } catch (err: any) {
                        setError(err.message);
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="mt-2.5 self-end rounded-lg bg-ink-900 px-3 py-1.5 text-xs font-semibold text-white disabled:bg-stone-300"
                  >
                    Add to Group
                  </button>
                </div>
              ))}
            </div>
          </section>

          <aside className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm lg:sticky lg:top-6 lg:self-start">
            <h2 className="text-sm font-bold text-ink-900">Shared Cart Breakdown</h2>
            {group.members.filter((m: any) => m.active).map((m: any) => (
              <div key={m.user_id} className="rounded-xl bg-stone-50 p-3">
                <div className="flex justify-between text-xs font-semibold">
                  <span>{m.display_name} {m.role === "ORGANIZER" ? "(Host)" : ""}</span>
                  <span>₹{m.subtotal}</span>
                </div>
                <div className="mt-1.5 space-y-1">
                  {m.items.length === 0 ? (
                    <p className="text-[11px] text-stone-400">No items yet</p>
                  ) : (
                    m.items.map((item: any) => (
                      <div key={item.id} className="flex items-center justify-between text-[11px] text-stone-600">
                        <span>{item.quantity}x {item.dish_name} (₹{item.line_total})</span>
                        <button
                          onClick={async () => {
                            try {
                              const res = await apiFetch(`/api/groups/${group.id}/items/${item.id}`, {
                                method: "DELETE",
                              });
                              setGroup(res.group);
                            } catch (err: any) {
                              setError(err.message);
                            }
                          }}
                          className="text-stone-400 hover:text-red-500"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ))}

            <div className="border-t border-stone-100 pt-3 text-xs">
              <div className="flex justify-between font-bold text-ink-900">
                <span>Grand Total (incl. fees & GST)</span>
                <span>₹{group.pricing.total}</span>
              </div>
            </div>

            {group.is_organizer && group.status === "OPEN" && (
              <button
                onClick={async () => {
                  const res = await apiFetch(`/api/groups/${group.id}/close`, { method: "POST" });
                  setGroup(res.group);
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-ink-900 py-2.5 text-xs font-semibold text-white"
              >
                <Lock className="h-3.5 w-3.5" /> Close Cart for Checkout
              </button>
            )}

            {group.is_organizer && group.status === "CLOSED" && !preview && (
              <button
                onClick={async () => {
                  const res = await apiFetch(`/api/groups/${group.id}/preview`, { method: "POST", body: JSON.stringify({}) });
                  setPreview(res.preview);
                }}
                className="w-full rounded-xl bg-ink-900 py-2.5 text-xs font-semibold text-white"
              >
                Preview Final Group Order
              </button>
            )}

            {preview && group.status === "CLOSED" && (
              <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                  <ShieldCheck className="h-4 w-4" />
                  <span>{preview.confirmation_id}</span>
                </div>
                <button
                  onClick={async () => {
                    const res = await apiFetch(`/api/groups/${group.id}/place`, {
                      method: "POST",
                      body: JSON.stringify({
                        confirmation_id: preview.confirmation_id,
                        reconfirmed_high_value: true,
                      }),
                    });
                    setGroup({ ...group, status: "ORDERED", order_id: res.order.id });
                    setPreview(null);
                  }}
                  className="w-full rounded-xl bg-brand-500 py-2 text-xs font-semibold text-white"
                >
                  Confirm & Place Group Order
                </button>
              </div>
            )}

            {group.status === "ORDERED" && (
              <div className="rounded-xl bg-emerald-50 p-3 text-center text-xs font-semibold text-emerald-800">
                Group order placed! ID: {group.order_id}
              </div>
            )}
          </aside>
        </div>
      ) : null}
    </main>
  );
}
