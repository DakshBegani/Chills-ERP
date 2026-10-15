"use client";

import { FormEvent, useState } from "react";
import { copy } from "@/lib/content";

type AddPartyButtonProps = {
  variant?: "primary" | "secondary";
  compact?: boolean;
};

const categories = ["DEALER", "RETAILER", "DISTRIBUTOR", "OTHER"] as const;

type PartyFormState = {
  name: string;
  contactPerson: string;
  phone: string;
  whatsapp: string;
  beatCode: string;
  billingAddress: string;
  deliveryAddress: string;
  gstNumber: string;
  category: (typeof categories)[number];
  creditLimit: string;
  openingBalance: string;
};

const emptyForm: PartyFormState = {
  name: "",
  contactPerson: "",
  phone: "",
  whatsapp: "",
  beatCode: "",
  billingAddress: "",
  deliveryAddress: "",
  gstNumber: "",
  category: "DEALER",
  creditLimit: "0",
  openingBalance: "0"
};

async function parseJsonResponse(response: Response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text) as { data?: unknown; message?: string; error?: string };
  } catch {
    return { message: text };
  }
}

export function AddPartyButton({ variant = "secondary", compact = false }: AddPartyButtonProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [form, setForm] = useState<PartyFormState>(emptyForm);
  const [message, setMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  function updateField<K extends keyof PartyFormState>(key: K, value: PartyFormState[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function saveParty(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    if (!form.name.trim()) {
      setMessage("Party name is required.");
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch("/api/parties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          creditLimit: Number(form.creditLimit) || 0,
          openingBalance: Number(form.openingBalance) || 0
        })
      });
      const payload = await parseJsonResponse(response);
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? "Could not save party.");

      window.dispatchEvent(new CustomEvent("chills:party-created", { detail: payload.data }));
      setForm(emptyForm);
      setIsOpen(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save party.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <>
      <button className={`button ${variant} ${compact ? "compact-button" : ""}`} type="button" onClick={() => setIsOpen(true)}>
        {copy.common.addParty}
      </button>

      {isOpen ? (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-card party-modal-card" onSubmit={saveParty}>
            <header>
              <div>
                <p className="eyebrow">{copy.parties.eyebrow}</p>
                <h2>{copy.common.addParty}</h2>
                <p>Create a party once, then use it immediately in orders and delivery billing.</p>
              </div>
              <button className="icon-button" type="button" onClick={() => setIsOpen(false)} aria-label={copy.common.closeDetails}>
                ×
              </button>
            </header>

            <div className="form-grid party-form-grid">
              <div className="field span-2">
                <label>Party name</label>
                <input value={form.name} onChange={(event) => updateField("name", event.target.value)} autoFocus />
              </div>
              <div className="field">
                <label>Contact person</label>
                <input value={form.contactPerson} onChange={(event) => updateField("contactPerson", event.target.value)} />
              </div>
              <div className="field">
                <label>Phone</label>
                <input value={form.phone} onChange={(event) => updateField("phone", event.target.value)} inputMode="tel" />
              </div>
              <div className="field">
                <label>WhatsApp</label>
                <input value={form.whatsapp} onChange={(event) => updateField("whatsapp", event.target.value)} inputMode="tel" />
              </div>
              <div className="field">
                <label>Beat / route</label>
                <input value={form.beatCode} onChange={(event) => updateField("beatCode", event.target.value.toUpperCase())} placeholder="BT1" />
              </div>
              <div className="field">
                <label>Category</label>
                <select value={form.category} onChange={(event) => updateField("category", event.target.value as PartyFormState["category"])}>
                  {categories.map((category) => (
                    <option key={category} value={category}>{category}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Credit limit</label>
                <input value={form.creditLimit} onChange={(event) => updateField("creditLimit", event.target.value)} inputMode="decimal" />
              </div>
              <div className="field span-2">
                <label>Billing address</label>
                <textarea value={form.billingAddress} onChange={(event) => updateField("billingAddress", event.target.value)} />
              </div>
              <div className="field span-2">
                <label>Delivery address</label>
                <textarea value={form.deliveryAddress} onChange={(event) => updateField("deliveryAddress", event.target.value)} />
              </div>
              <div className="field">
                <label>GST number</label>
                <input value={form.gstNumber} onChange={(event) => updateField("gstNumber", event.target.value.toUpperCase())} />
              </div>
              <div className="field">
                <label>Opening balance</label>
                <input value={form.openingBalance} onChange={(event) => updateField("openingBalance", event.target.value)} inputMode="decimal" />
              </div>
            </div>

            {message ? <div className="warning">{message}</div> : null}

            <div className="modal-actions">
              <button className="button secondary" type="button" onClick={() => setIsOpen(false)}>{copy.common.cancel}</button>
              <button className="button primary glow" type="submit" disabled={isSaving}>{isSaving ? "Saving..." : copy.common.addParty}</button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}
