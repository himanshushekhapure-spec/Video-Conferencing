"use client";

import { AuthLayout } from "@/components/layout/auth-layout";
import Link from "next/link";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Mail, KeyRound } from "lucide-react";

export default function ForgotPasswordPage() {
    const [email, setEmail] = useState("");
    const [submitted, setSubmitted] = useState(false);
    const [error, setError] = useState("");

    function handleSubmit(e: React.FormEvent) {
        e.preventDefault();
        if (!email.trim() || !email.includes("@")) {
            setError("Please enter a valid email address.");
            return;
        }
        setError("");
        setSubmitted(true);
    }

    return (
        <AuthLayout>
            <div className="flex flex-col gap-6">

                {/* Icon */}
                <div className="flex size-12 items-center justify-center rounded-xl bg-primary/10">
                    <KeyRound className="size-6 text-primary" />
                </div>

                {!submitted ? (
                    /* ── Request form ─────────────────────────────────────────────── */
                    <>
                        <div>
                            <h1 className="text-2xl font-semibold tracking-tight text-card-foreground">
                                Forgot your password?
                            </h1>
                            <p className="mt-1.5 text-sm text-muted-foreground">
                                Enter the email address linked to your account and we&apos;ll
                                send you a reset link.
                            </p>
                        </div>

                        {/* Coming-soon notice */}
                        <div className="flex items-start gap-3 rounded-xl border border-amber-300/40 bg-amber-50 px-4 py-3 dark:border-amber-700/30 dark:bg-amber-900/20">
                            <Mail className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                            <p className="text-sm leading-relaxed text-amber-800 dark:text-amber-300">
                                Password reset emails are&nbsp;
                                <span className="font-semibold">not yet enabled</span>.
                                This feature is coming soon. In the meantime, please contact
                                your administrator.
                            </p>
                        </div>

                        {error && (
                            <p className="rounded-xl bg-destructive/10 px-4 py-2 text-sm text-destructive">
                                {error}
                            </p>
                        )}

                        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
                            <div className="space-y-2">
                                <label
                                    htmlFor="reset-email"
                                    className="block text-sm font-medium text-card-foreground"
                                >
                                    Email address
                                </label>
                                <Input
                                    id="reset-email"
                                    type="email"
                                    placeholder="you@company.com"
                                    autoComplete="email"
                                    value={email}
                                    onChange={(e) => {
                                        setEmail(e.target.value);
                                        if (error) setError("");
                                    }}
                                    required
                                />
                            </div>

                            {/* Disabled — email infra not wired up yet */}
                            <Button type="submit" fullWidth disabled>
                                Send reset link
                                <span className="ml-2 rounded-full bg-primary/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                                    Coming soon
                                </span>
                            </Button>
                        </form>
                    </>
                ) : (
                    /* ── Success state (shown after form submit) ─────────────────── */
                    <div className="flex flex-col gap-4">
                        <div>
                            <h1 className="text-2xl font-semibold tracking-tight text-card-foreground">
                                Check your inbox
                            </h1>
                            <p className="mt-1.5 text-sm text-muted-foreground">
                                If <span className="font-medium text-card-foreground">{email}</span> is
                                registered, you&apos;ll receive a reset link shortly.
                            </p>
                        </div>
                        <div className="rounded-xl border border-amber-300/40 bg-amber-50 px-4 py-3 dark:border-amber-700/30 dark:bg-amber-900/20">
                            <p className="text-sm text-amber-800 dark:text-amber-300">
                                Password reset emails are <span className="font-semibold">not yet enabled</span>.
                                Please contact your administrator for manual assistance.
                            </p>
                        </div>
                    </div>
                )}

                {/* Back to sign-in */}
                <Link
                    href="/sign-in"
                    className="flex items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-card-foreground"
                >
                    <ArrowLeft className="size-4" />
                    Back to sign in
                </Link>

            </div>
        </AuthLayout>
    );
}
