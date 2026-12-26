"use client";

import { useState } from "react";
import { MapPin, Minus, Plus, ShieldCheck, ShoppingBag, Trash2 } from "lucide-react";

interface CartSidebarProps {
  cart: any;
  preview: any;
  busy: boolean;
  deliveryAddress: string;
  onChangeAddress: (address: string) => void;
  onUpdateQty: (dishId: string, qty: number) => void;
  onClear: () => void;
  onPreview: () => void;
  onConfirmPlace: (confirmationId: string, reconfirmedHighValue: boolean) => void;
}

export function CartSidebar({
  cart,
  preview,
  busy,
  deliveryAddress,
  onChangeAddress,
  onUpdateQty,
  onClear,
  onPreview,
  onConfirmPlace,
}: CartSidebarProps) {
  const [doubleConfirmed, setDoubleConfirmed] = useState(false);

  const items = cart?.items ?? [];
  const pricing = cart?.pricing;

  return (
    <aside className="flex flex-col rounded-2xl border border-stone-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-stone-100 px-4 py-3">
        <div className="flex items-center gap-2 font-semibold text-ink-900">
          <ShoppingBag className="h-4 w-4 text-brand-500" />
          <span>Your Cart ({cart?.item_count ?? 0})</span>
        </div>
        {items.length > 0 && (
          <button
            onClick={onClear}
            className="text-xs text-stone-400 hover:text-red-500"
            disabled={busy}
          >
            Clear
          </button>
        )}
      </div>

      <div className="border-b border-stone-100 bg-stone-50/70 px-3.5 py-2.5">
        <label className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-stone-500">
          <MapPin className="h-3 w-3 text-brand-500" />
          Deliver to
        </label>
        <input
          value={deliveryAddress}
          onChange={(e) => onChangeAddress(e.target.value)}
          placeholder="Flat / street / landmark…"
          className="h-8 w-full rounded-lg border border-stone-200 bg-white px-2.5 text-xs outline-none focus:border-brand-500"
        />
      </div>

      {items.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-stone-400">
          Cart is empty. Ask Genie or pick dishes from a restaurant menu.
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-3 p-4">
          <div className="text-xs font-medium text-stone-500">
            From <span className="text-ink-900">{cart.restaurant_name}</span>
          </div>
          <div className="max-h-60 space-y-2.5 overflow-y-auto scrollbar-thin pr-1">
            {items.map((item: any) => (
              <div
                key={item.dish_id}
                className="flex items-center justify-between gap-2 rounded-xl border border-stone-100 bg-stone-50/60 p-2.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-ink-900">{item.dish_name}</p>
                  <p className="text-xs text-stone-500">₹{item.unit_price} each</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => onUpdateQty(item.dish_id, item.quantity - 1)}
                    disabled={busy}
                    className="flex h-6 w-6 items-center justify-center rounded-lg border border-stone-200 bg-white hover:bg-stone-100"
                    aria-label="Decrease quantity"
                  >
                    {item.quantity === 1 ? <Trash2 className="h-3 w-3 text-red-500" /> : <Minus className="h-3 w-3" />}
                  </button>
                  <span className="w-5 text-center text-xs font-semibold">{item.quantity}</span>
                  <button
                    onClick={() => onUpdateQty(item.dish_id, item.quantity + 1)}
                    disabled={busy}
                    className="flex h-6 w-6 items-center justify-center rounded-lg border border-stone-200 bg-white hover:bg-stone-100"
                    aria-label="Increase quantity"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          {pricing && (
            <div className="space-y-1 border-t border-stone-100 pt-3 text-xs text-stone-600">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>₹{pricing.subtotal}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivery ({pricing.distance_km} km)</span>
                <span>₹{pricing.delivery_fee}</span>
              </div>
              <div className="flex justify-between">
                <span>Platform fee</span>
                <span>₹{pricing.platform_fee}</span>
              </div>
              <div className="flex justify-between">
                <span>GST (5%)</span>
                <span>₹{pricing.taxes}</span>
              </div>
              <div className="flex justify-between pt-1.5 text-sm font-bold text-ink-900">
                <span>Total</span>
                <span>₹{pricing.total}</span>
              </div>
              <p className="text-[11px] text-stone-500">
                ETA ~{pricing.eta_minutes} mins ({pricing.prep_minutes}m prep + {pricing.travel_minutes}m travel)
              </p>
              {pricing.exceeds_budget && (
                <p className="rounded-lg bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800">
                  Exceeds your ₹{pricing.budget} budget.
                </p>
              )}
            </div>
          )}

          {!preview ? (
            <button
              onClick={() => {
                setDoubleConfirmed(false);
                onPreview();
              }}
              disabled={busy}
              className="mt-1 w-full rounded-xl bg-ink-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-ink-700 disabled:opacity-50"
            >
              Preview Order & Get Confirmation ID
            </button>
          ) : (
            <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                <ShieldCheck className="h-4 w-4" />
                <span>Verified Preview • {preview.confirmation_id}</span>
              </div>
              <p className="text-[11px] text-emerald-700">
                Single-use token bound to your cart. Total: ₹{preview.pricing.total}.
              </p>
              {preview.requires_reconfirmation && (
                <label className="flex items-start gap-2 rounded-lg bg-amber-100/70 p-2 text-[11px] text-amber-900">
                  <input
                    type="checkbox"
                    checked={doubleConfirmed}
                    onChange={(e) => setDoubleConfirmed(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    I explicitly re-confirm this order exceeds ₹2,000 (₹{preview.pricing.total}).
                  </span>
                </label>
              )}
              <button
                onClick={() => onConfirmPlace(preview.confirmation_id, doubleConfirmed)}
                disabled={busy || (preview.requires_reconfirmation && !doubleConfirmed)}
                className="w-full rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-600 disabled:opacity-50"
              >
                Confirm & Place Order (₹{preview.pricing.total})
              </button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
