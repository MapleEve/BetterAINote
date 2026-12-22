"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useLanguage } from "@/components/language-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
    Card,
    CardContent,
    CardDescription,
    CardHeader,
    CardTitle,
} from "@/components/ui/card";
import {
    Field,
    FieldDescription,
    FieldGroup,
    FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { signIn } from "@/lib/auth-client";
import {
    navigateAndRefreshBrowserRoute,
    useBrowserRouteController,
} from "@/lib/platform/browser-router";

function isWorkspaceRegisteredError(error: unknown) {
    const errorRecord =
        error && typeof error === "object"
            ? (error as Record<string, unknown>)
            : null;
    const serverMessage =
        typeof errorRecord?.error === "string"
            ? errorRecord.error
            : typeof errorRecord?.message === "string"
              ? errorRecord.message
              : undefined;

    return (
        errorRecord?.status === 403 ||
        serverMessage === "Registration is disabled"
    );
}

export function LoginForm({
    intent = "login",
    returnError,
    registrationOpen = false,
}: {
    intent?: "login" | "setup";
    /** Why the visitor came back here from a sign-in link. */
    returnError?: "link-invalid" | "failed";
    registrationOpen?: boolean;
}) {
    const router = useBrowserRouteController();
    const { t } = useLanguage();
    const emailRef = useRef<HTMLInputElement>(null);
    const shouldFocusEmailRef = useRef(false);
    const [isLoading, setIsLoading] = useState(false);
    const [isLocalLoading, setIsLocalLoading] = useState(false);
    const [isMounted, setIsMounted] = useState(false);
    const [formState, setFormState] = useState<{
        kind: "error" | "success";
        message: string;
    } | null>(
        returnError
            ? {
                  kind: "error",
                  message: t(
                      returnError === "link-invalid"
                          ? "auth.linkInvalid"
                          : "auth.signInFailed",
                  ),
              }
            : null,
    );

    useEffect(() => {
        setIsMounted(true);
    }, []);

    useEffect(() => {
        // The input is disabled while sending, which drops its focus.
        if (isLoading || !shouldFocusEmailRef.current) return;
        shouldFocusEmailRef.current = false;
        emailRef.current?.focus();
    }, [isLoading]);

    function resolveAuthError(error: unknown, fallbackKey: string) {
        return isWorkspaceRegisteredError(error)
            ? t("auth.workspaceRegistered")
            : t(fallbackKey);
    }

    async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (isLoading || isLocalLoading) return;

        const formData = new FormData(event.currentTarget);
        const emailValue = String(formData.get("email") ?? "").trim();
        const validity = emailRef.current?.validity;
        if (validity && !validity.valid) {
            setFormState({
                kind: "error",
                message: t(
                    validity.valueMissing
                        ? "auth.emailRequired"
                        : "auth.emailInvalid",
                ),
            });
            emailRef.current?.focus();
            return;
        }

        setIsLoading(true);
        setFormState(null);

        try {
            const result = await signIn.magicLink({
                email: emailValue,
                callbackURL: "/dashboard",
                newUserCallbackURL: "/onboarding",
                errorCallbackURL: "/login",
            });
            if (result.error) {
                const message = resolveAuthError(
                    result.error,
                    "auth.linkFailed",
                );
                shouldFocusEmailRef.current = true;
                setFormState({ kind: "error", message });
                toast.error(message);
                return;
            }
            const message = t("auth.linkSent");
            setFormState({ kind: "success", message });
            toast.success(message);
        } catch (error) {
            const message = resolveAuthError(error, "auth.linkFailed");
            shouldFocusEmailRef.current = true;
            setFormState({ kind: "error", message });
            toast.error(message);
        } finally {
            setIsLoading(false);
        }
    }

    async function handleLocalUse() {
        if (isLoading || isLocalLoading) return;

        setIsLocalLoading(true);
        setFormState(null);

        try {
            const result = await signIn.anonymous();
            if (result.error) {
                const message = resolveAuthError(
                    result.error,
                    "auth.localFailed",
                );
                setFormState({ kind: "error", message });
                toast.error(message);
                return;
            }
            toast.success(t("auth.localStarted"));
            navigateAndRefreshBrowserRoute(router, "/dashboard");
        } catch (error) {
            const message = resolveAuthError(error, "auth.localFailed");
            setFormState({ kind: "error", message });
            toast.error(message);
        } finally {
            setIsLocalLoading(false);
        }
    }

    const isBusy = isLoading || isLocalLoading;
    const invalid = formState?.kind === "error";
    const isSetup = intent === "setup";
    const title = t(isSetup ? "auth.setupTitle" : "auth.loginTitle");
    const cardHeading = t(isSetup ? "auth.setupHeading" : "auth.loginHeading");
    const subtitle = t(
        isSetup && registrationOpen
            ? "auth.setupSubtitle"
            : "auth.loginSubtitle",
    );
    return (
        <main className="grid min-h-svh place-items-center bg-background px-6 py-10 text-foreground">
            <Card className="w-full max-w-sm">
                <form noValidate onSubmit={handleSubmit} aria-busy={isBusy}>
                    <CardHeader>
                        <CardTitle>{cardHeading}</CardTitle>
                        <CardDescription>{t("auth.method")}</CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-col items-center text-center">
                        <Image
                            className="mt-6 mb-3.5 size-9"
                            src="/assets/logo-mark-steel.svg"
                            alt=""
                            width={36}
                            height={36}
                            unoptimized
                        />
                        <CardTitle className="mb-1 text-lg">{title}</CardTitle>
                        <CardDescription className="mb-4.5 text-xs">
                            {subtitle}
                        </CardDescription>
                        <FieldGroup className="mx-auto w-full max-w-xs gap-3">
                            <Field>
                                <FieldLabel htmlFor="email" className="sr-only">
                                    {t("auth.email")}
                                </FieldLabel>
                                <Input
                                    ref={emailRef}
                                    id="email"
                                    name="email"
                                    type="email"
                                    defaultValue=""
                                    required
                                    disabled={!isMounted || isBusy}
                                    autoComplete="email"
                                    aria-invalid={invalid}
                                    aria-describedby={
                                        formState
                                            ? "auth-form-message"
                                            : undefined
                                    }
                                    placeholder="mei@example.com"
                                    onChange={() => {
                                        if (formState) setFormState(null);
                                    }}
                                />
                                {formState ? (
                                    <Alert
                                        id="auth-form-message"
                                        className="text-left"
                                        role={
                                            formState.kind === "success"
                                                ? "status"
                                                : "alert"
                                        }
                                        aria-live={
                                            formState.kind === "success"
                                                ? "polite"
                                                : "assertive"
                                        }
                                        variant={
                                            formState.kind === "error"
                                                ? "statusError"
                                                : "default"
                                        }
                                    >
                                        <AlertDescription>
                                            {formState.message}
                                        </AlertDescription>
                                    </Alert>
                                ) : null}
                            </Field>
                            <Field className="gap-3">
                                <Button
                                    type="submit"
                                    disabled={!isMounted || isBusy}
                                    aria-busy={isLoading}
                                    variant="default"
                                    className="w-full"
                                >
                                    {isLoading ? (
                                        <>
                                            <Spinner aria-hidden="true" />
                                            {t("auth.sendingLink")}
                                        </>
                                    ) : (
                                        t("auth.sendLink")
                                    )}
                                </Button>
                                <FieldDescription className="text-center">
                                    {t("auth.localPrefix")}{" "}
                                    <Button
                                        type="button"
                                        disabled={!isMounted || isBusy}
                                        aria-busy={isLocalLoading}
                                        variant="link"
                                        onClick={() => void handleLocalUse()}
                                    >
                                        {isLocalLoading ? (
                                            <>
                                                <Spinner aria-hidden="true" />
                                                {t("auth.localStarting")}
                                            </>
                                        ) : (
                                            t("auth.localUse")
                                        )}
                                    </Button>
                                </FieldDescription>
                            </Field>
                        </FieldGroup>
                    </CardContent>
                </form>
            </Card>
        </main>
    );
}
