"use client";

import { Check, Languages } from "lucide-react";
import { useActiveRole } from "@/components/AppProviders";
import type { Language } from "@/lib/labels";

/**
 * The language switch. Devanagari is the default for delivery and marketing
 * logins and English for the office, but this overrides that for good — the
 * choice is per phone, so one person switching does not change anyone else's
 * screens.
 */
export function LanguageSetting() {
  const { language, labels, changeLanguage } = useActiveRole();

  const options: { value: Language; label: string; sample: string }[] = [
    { value: "hi", label: labels.languageHindi, sample: "QR स्कैन करें · बिल बनाएँ" },
    { value: "en", label: labels.languageEnglish, sample: "Scan shop QR · Generate invoice" }
  ];

  return (
    <div className="panel language-panel">
      <div className="section-toolbar">
        <h2><Languages size={18} aria-hidden="true" /> {labels.languageSection}</h2>
      </div>
      <p className="language-hint">{labels.languageHint}</p>
      <div className="language-options" role="radiogroup" aria-label={labels.languageSection}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={language === option.value}
            className={`language-option${language === option.value ? " active" : ""}`}
            onClick={() => changeLanguage(option.value)}
          >
            <span className="language-option-head">
              <strong>{option.label}</strong>
              {language === option.value ? <Check size={17} aria-hidden="true" /> : null}
            </span>
            <small>{option.sample}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
