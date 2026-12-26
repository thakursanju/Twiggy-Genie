"use client";

import { CheckCircle2, Clock, FastForward, XCircle } from "lucide-react";

const LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

interface OrderTrackerProps {
  orders: any[];
  onAdvance: (orderId: string, nextStatus: string) => void;
  onCancel: (orderId: string) => void;
}

export function OrderTracker({ orders, onAdvance, onCancel }: OrderTrackerProps) {
  if (orders.length === 0) {
    return (
      <div className="rounded-2xl border border-stone-200 bg-white p-10 text-center text-sm text-stone-400">
        No orders yet. Place your first confirmed order via Genie or the menu!
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {orders.map((order) => {
        const idx = LIFECYCLE.indexOf(order.status);
        const nextStatus = idx >= 0 && idx < LIFECYCLE.length - 1 ? LIFECYCLE[idx + 1] : null;
        const cancelled = order.status === "CANCELLED";

        return (
          <div key={order.id} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-stone-500">{order.id}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      cancelled
                        ? "bg-red-50 text-red-700"
                        : order.status === "DELIVERED"
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-brand-50 text-brand-700"
                    }`}
                  >
                    {order.status}
                  </span>
                </div>
                <h3 className="mt-1 font-semibold text-ink-900">{order.restaurant_name}</h3>
                <p className="text-xs text-stone-500">
                  {order.items.map((i: any) => `${i.quantity}x ${i.dish_name}`).join(", ")}
                </p>
              </div>
              <div className="text-right">
                <p className="text-base font-bold text-ink-900">₹{order.total}</p>
                <p className="flex items-center justify-end gap-1 text-xs text-stone-500">
                  <Clock className="h-3 w-3" /> ~{order.eta_minutes} mins ({order.distance_km} km)
                </p>
              </div>
            </div>

            {!cancelled && (
              <div className="mt-4 grid grid-cols-5 gap-1.5">
                {LIFECYCLE.map((step, i) => (
                  <div key={step} className="flex flex-col gap-1">
                    <div
                      className={`h-1.5 rounded-full transition ${
                        i <= idx ? "bg-brand-500" : "bg-stone-200"
                      }`}
                    />
                    <span className="text-[10px] font-medium text-stone-500">{step.replace(/_/g, " ")}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3">
              <div className="text-[11px] text-stone-400">
                Confirmation: <span className="font-mono">{order.confirmation_id}</span>
              </div>
              <div className="flex gap-2">
                {nextStatus && (
                  <button
                    onClick={() => onAdvance(order.id, nextStatus)}
                    className="inline-flex items-center gap-1 rounded-lg border border-stone-200 px-3 py-1.5 text-xs font-medium text-ink-900 hover:bg-stone-50"
                  >
                    <FastForward className="h-3.5 w-3.5" /> Simulate: {nextStatus}
                  </button>
                )}
                {order.can_cancel && (
                  <button
                    onClick={() => onCancel(order.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Cancel
                  </button>
                )}
                {order.status === "DELIVERED" && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Delivered
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
