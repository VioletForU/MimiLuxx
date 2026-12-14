"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { friendlyAuthError } from "@/lib/authErrors";
import AuthShell from "@/components/auth/AuthShell";
import { FormAlert, PasswordField, PasswordStrength, SubmitButton, TextField } from "@/components/auth/fields";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [formError, setFormError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const supabase = createClient();
  const router = useRouter();

  // Step 2: reset by typing the code from the email (works inside the installed app).
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [codeError, setCodeError] = useState<string | undefined>();
  const [pwError, setPwError] = useState<string | undefined>();
  const [confirmError, setConfirmError] = useState<string | undefined>();
  const [codeLoading, setCodeLoading] = useState(false);

  async function handleCodeSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    const token = code.replace(/\s/g, "");
    const badCode = !/^\d{6,10}$/.test(token);
    const tooShort = newPassword.length < 8;
    const mismatch = confirmPassword !== newPassword;
    setCodeError(badCode ? "Enter the code from the email." : undefined);
    setPwError(tooShort ? "Use at least 8 characters." : undefined);
    setConfirmError(mismatch ? "Passwords don't match." : undefined);
    if (badCode || tooShort || mismatch || !sentTo) return;

    setCodeLoading(true);
    const { error: otpError } = await supabase.auth.verifyOtp({
      email: sentTo,
      token,
      type: "recovery",
    });
    if (otpError) {
      setCodeLoading(false);
      setFormError("That code is invalid or has expired. Request a new one.");
      return;
    }
    const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
    setCodeLoading(false);
    if (updateError) {
      setFormError(friendlyAuthError(updateError.message));
      return;
    }
    router.push("/dashboard");
    router.refresh();
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);

    const address = email.trim();
    if (!EMAIL_PATTERN.test(address)) {
      setFieldError("Enter a valid email address.");
      document.getElementById("email")?.focus();
      return;
    }
    setFieldError(undefined);

    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(address, {
      redirectTo: `${window.location.origin}/auth/confirm?next=/reset-password`,
    });
    setLoading(false);

    if (error) {
      setFormError(friendlyAuthError(error.message));
      return;
    }

    setSentTo(address);
  }

  if (sentTo) {
    return (
      <AuthShell
        title="Check your inbox"
        subtitle={`If an account exists for ${sentTo}, we've emailed you a reset link and a code.`}
      >
        <form onSubmit={handleCodeSubmit} noValidate className="space-y-5">
          <p className="text-sm text-neutral-700">
            Tap the link in the email, or type the code here to choose a new password without leaving
            this screen.
          </p>
          <FormAlert message={formError} />

          <TextField
            id="code"
            label="Code from the email"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setCodeError(undefined);
            }}
            error={codeError}
          />

          <div>
            <PasswordField
              id="newPassword"
              label="New password"
              autoComplete="new-password"
              hint="At least 8 characters."
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                setPwError(undefined);
              }}
              error={pwError}
            />
            <PasswordStrength password={newPassword} />
          </div>

          <PasswordField
            id="confirmNewPassword"
            label="Confirm new password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              setConfirmError(undefined);
            }}
            error={confirmError}
          />

          <SubmitButton loading={codeLoading} loadingText="Updating...">
            Update password
          </SubmitButton>

          <Link
            href="/login"
            className="flex w-full items-center justify-center text-sm font-medium text-neutral-600 underline-offset-4 hover:text-neutral-900 hover:underline"
          >
            Back to log in
          </Link>
          <button
            type="button"
            onClick={() => {
              setSentTo(null);
              setFormError(null);
              setCode("");
            }}
            className="w-full text-sm font-medium text-neutral-600 underline-offset-4 hover:text-neutral-900 hover:underline"
          >
            Use a different email
          </button>
        </form>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter the email you signed up with and we'll send you a reset link."
      footer={
        <>
          Remembered it?{" "}
          <Link
            href="/login"
            className="font-semibold text-neutral-900 underline underline-offset-4 hover:text-[#EA2323]"
          >
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <FormAlert message={formError} />

        <TextField
          id="email"
          type="email"
          label="Email"
          autoComplete="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setFieldError(undefined);
          }}
          error={fieldError}
        />

        <SubmitButton loading={loading} loadingText="Sending...">
          Send reset link
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
