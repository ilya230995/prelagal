"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { buildDocument, defaultValues, MAX_YEARS, todayIso, type NdaValues, type Party } from "@/lib/nda";
import { downloadPdf } from "@/lib/pdf";
import { NdaPreview } from "./NdaPreview";

const input =
  "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm font-medium text-zinc-800">{label}</span>
      {hint && <span className="block text-xs text-zinc-500">{hint}</span>}
      {children}
    </label>
  );
}

/** Whole number of years, 1..MAX_YEARS. Keeps its own text so the field can be cleared and retyped;
 *  valid values update the form immediately, and blur restores the last valid value. */
function YearsInput({
  value,
  onChange,
  label,
  disabled,
}: {
  value: number;
  onChange: (n: number) => void;
  label: string;
  disabled: boolean;
}) {
  const [text, setText] = useState(String(value));
  return (
    <input
      type="number"
      inputMode="numeric"
      min={1}
      max={MAX_YEARS}
      step={1}
      aria-label={label}
      className={`${input} w-20`}
      value={text}
      disabled={disabled}
      onChange={(e) => {
        setText(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value.trim() !== "" && Number.isInteger(n) && n >= 1 && n <= MAX_YEARS) onChange(n);
      }}
      onBlur={() => setText(String(value))}
    />
  );
}

function Radio({
  name,
  id,
  checked,
  onSelect,
  children,
}: {
  name: string;
  id: string;
  checked: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 text-sm text-zinc-800">
      <input type="radio" id={id} name={name} checked={checked} onChange={onSelect} />
      {children}
    </div>
  );
}

function PartyFields({ title, party, onChange }: { title: string; party: Party; onChange: (p: Party) => void }) {
  const set = (k: keyof Party) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    onChange({ ...party, [k]: e.target.value });
  return (
    <fieldset className="space-y-3 rounded-lg border border-zinc-200 p-4">
      <legend className="px-1 text-sm font-semibold text-zinc-900">{title}</legend>
      <Field label="Print name"><input className={input} value={party.name} onChange={set("name")} /></Field>
      <Field label="Title"><input className={input} value={party.title} onChange={set("title")} /></Field>
      <Field label="Company"><input className={input} value={party.company} onChange={set("company")} /></Field>
      <Field label="Notice address" hint="Email or postal address">
        <textarea className={input} rows={2} value={party.address} onChange={set("address")} />
      </Field>
    </fieldset>
  );
}

export function NdaCreator({ terms }: { terms: string }) {
  const uid = useId();
  const [v, setV] = useState<NdaValues>(() => defaultValues());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Default the effective date to today; done after mount so the server-rendered shell stays static.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time client-only initialisation
    setV((p) => (p.effectiveDate ? p : { ...p, effectiveDate: todayIso() }));
  }, []);

  const blocks = useMemo(() => buildDocument(terms, v), [terms, v]);

  const update = <K extends keyof NdaValues>(k: K, value: NdaValues[K]) => setV((p) => ({ ...p, [k]: value }));

  const download = async () => {
    setBusy(true);
    setError(null);
    try {
      await downloadPdf(blocks);
    } catch (e) {
      console.error(e);
      setError("Couldn’t generate the PDF. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto grid w-full max-w-7xl gap-8 px-4 py-8 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); download(); }}>
        <header>
          <h1 className="text-xl font-bold text-zinc-900">Mutual NDA creator</h1>
          <p className="text-sm text-zinc-600">Fill in the details; the agreement updates as you type.</p>
        </header>

        <Field label="Purpose" hint="How Confidential Information may be used">
          <textarea className={input} rows={3} value={v.purpose} onChange={(e) => update("purpose", e.target.value)} />
        </Field>

        <Field label="Effective date">
          <input type="date" className={input} value={v.effectiveDate} onChange={(e) => update("effectiveDate", e.target.value)} />
        </Field>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-zinc-800">MNDA term</legend>
          <Radio name="termKind" id={`${uid}-expires`} checked={v.termKind === "expires"} onSelect={() => update("termKind", "expires")}>
            <label htmlFor={`${uid}-expires`}>Expires after</label>
            <YearsInput label="MNDA term in years" value={v.termYears} onChange={(n) => update("termYears", n)} disabled={v.termKind !== "expires"} />
            <span aria-hidden="true">year(s)</span>
          </Radio>
          <Radio name="termKind" id={`${uid}-continues`} checked={v.termKind === "continues"} onSelect={() => update("termKind", "continues")}>
            <label htmlFor={`${uid}-continues`}>Continues until terminated</label>
          </Radio>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-zinc-800">Term of confidentiality</legend>
          <Radio name="confidentialityKind" id={`${uid}-conf-years`} checked={v.confidentialityKind === "years"} onSelect={() => update("confidentialityKind", "years")}>
            <YearsInput label="Confidentiality term in years" value={v.confidentialityYears} onChange={(n) => update("confidentialityYears", n)} disabled={v.confidentialityKind !== "years"} />
            <label htmlFor={`${uid}-conf-years`}>year(s) from effective date</label>
          </Radio>
          <Radio name="confidentialityKind" id={`${uid}-conf-perpetuity`} checked={v.confidentialityKind === "perpetuity"} onSelect={() => update("confidentialityKind", "perpetuity")}>
            <label htmlFor={`${uid}-conf-perpetuity`}>In perpetuity</label>
          </Radio>
        </fieldset>

        <Field label="Governing law" hint="State, e.g. Delaware">
          <input className={input} value={v.governingLaw} onChange={(e) => update("governingLaw", e.target.value)} />
        </Field>
        <Field label="Jurisdiction" hint="City or county and state, e.g. “courts located in New Castle, DE”">
          <input className={input} value={v.jurisdiction} onChange={(e) => update("jurisdiction", e.target.value)} />
        </Field>
        <Field label="MNDA modifications" hint="Optional">
          <textarea className={input} rows={3} value={v.modifications} onChange={(e) => update("modifications", e.target.value)} />
        </Field>

        <PartyFields title="Party 1" party={v.party1} onChange={(p) => update("party1", p)} />
        <PartyFields title="Party 2" party={v.party2} onChange={(p) => update("party2", p)} />

        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
        >
          {busy ? "Generating…" : "Download PDF"}
        </button>
      </form>

      <section aria-label="Document preview" className="min-w-0">
        <div className="rounded-lg border border-zinc-200 bg-white p-8 shadow-sm lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
          <NdaPreview blocks={blocks} />
        </div>
      </section>
    </div>
  );
}
