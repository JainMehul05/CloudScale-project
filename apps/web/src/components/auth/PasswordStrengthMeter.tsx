"use client";

import { Check } from "lucide-react";
import { getPasswordStrengthLabel, PASSWORD_REQUIREMENTS } from "@/lib/password";

interface PasswordStrengthMeterProps {
  id?: string;
  password: string;
  score: number;
}

export function PasswordStrengthMeter({ id, password, score }: PasswordStrengthMeterProps) {
  const checks = [
    { short: `${PASSWORD_REQUIREMENTS.minLength}+`, label: `At least ${PASSWORD_REQUIREMENTS.minLength} characters`, met: password.length >= PASSWORD_REQUIREMENTS.minLength },
    { short: "A–Z", label: "Uppercase letter", met: /[A-Z]/.test(password) },
    { short: "a–z", label: "Lowercase letter", met: /[a-z]/.test(password) },
    { short: "0–9", label: "Number", met: /[0-9]/.test(password) },
    { short: "!?#", label: "Symbol", met: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(password) },
  ];

  const tone = !password ? "idle" : score <= 2 ? "weak" : score <= 4 ? "fair" : "strong";

  return (
    <div className="auth-strength" id={id} data-tone={tone}>
      <div className="auth-strength-top">
        <div className="auth-strength-bars" aria-hidden="true">
          {Array.from({ length: 5 }, (_, index) => (
            <span key={index} className="auth-strength-seg">
              <i className="auth-strength-seg-fill" data-filled={index < score} />
            </span>
          ))}
        </div>
        <span className="auth-strength-label" role="status" aria-live="polite">
          {password ? getPasswordStrengthLabel(score) : `${PASSWORD_REQUIREMENTS.minLength}+ chars`}
        </span>
      </div>
      <ul className="auth-strength-chips" aria-label="Password requirements">
        {checks.map(({ short, label, met }) => (
          <li key={short} className="auth-strength-chip" data-met={met} aria-label={`${label}${met ? " (met)" : " (required)"}`}>
            {met && <Check size={10} strokeWidth={2.6} aria-hidden="true" />}
            <span>{short}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
