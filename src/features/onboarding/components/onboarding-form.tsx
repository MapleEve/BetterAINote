"use client";

import { CheckCircle2, Database, Loader2, UserRound } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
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
    FieldContent,
    FieldControl,
    FieldDescription,
    FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { DataSourceFieldControl } from "@/features/data-sources/data-source-field-control";
import { useOnboardingDataSource } from "@/features/data-sources/use-onboarding-data-source";
import type { SourceProvider } from "@/lib/data-sources/catalog";
import {
    getSourceAuthModeDisplayLabel,
    getSourceProviderLabel,
} from "@/lib/data-sources/presentation";
import {
    navigateAndRefreshBrowserRoute,
    useBrowserRouteController,
} from "@/lib/platform/browser-router";
import { cn } from "@/lib/utils";

interface OnboardingFormProps {
    onConnected?: () => void;
}

const ONBOARDING_DATA_SOURCES_ENDPOINT = "/api/data-sources";

const ONBOARDING_STEPS = [
    "source",
    "transcription",
    "speakers",
    "finish",
] as const;

type OnboardingStepId = (typeof ONBOARDING_STEPS)[number];
type ConnectedSource = { provider: SourceProvider; authMode?: string };
type DefaultTranscriptionSource = "dingtalk-a1" | "ticnote" | "feishu-minutes";

const DEFAULT_TRANSCRIPTION_SOURCES = [
    "dingtalk-a1",
    "ticnote",
    "feishu-minutes",
] as const satisfies readonly DefaultTranscriptionSource[];

function isDefaultTranscriptionSource(
    provider: SourceProvider,
): provider is DefaultTranscriptionSource {
    return DEFAULT_TRANSCRIPTION_SOURCES.some((id) => id === provider);
}

function getStepIndex(step: OnboardingStepId) {
    return ONBOARDING_STEPS.indexOf(step);
}

export function OnboardingForm({ onConnected }: OnboardingFormProps) {
    const router = useBrowserRouteController();
    const { language, t } = useLanguage();
    const [isRestoring, setIsRestoring] = useState(true);
    const [restoreFailed, setRestoreFailed] = useState(false);
    const [connectedSource, setConnectedSource] =
        useState<ConnectedSource | null>(null);
    const [activeStep, setActiveStep] = useState<OnboardingStepId>("source");
    const [defaultTranscriptionSource, setDefaultTranscriptionSource] =
        useState<DefaultTranscriptionSource | null>(null);
    const [speakerName, setSpeakerName] = useState("");
    const [speakerVoiceprint, setSpeakerVoiceprint] = useState("");
    const [voiceprintEdited, setVoiceprintEdited] = useState(false);
    const [speakerState, setSpeakerState] = useState<
        "idle" | "saving" | "saved" | "error"
    >("idle");
    const [finishError, setFinishError] = useState<string | null>(null);
    const [isFinishing, setIsFinishing] = useState(false);
    // What the server has, to tell unsaved edits apart.
    const [savedTranscription, setSavedTranscription] = useState<{
        provider: DefaultTranscriptionSource | null;
    } | null>(null);
    const [savedSpeaker, setSavedSpeaker] = useState<{
        name: string;
        voiceprint: string;
    } | null>(null);
    const stepPanelRef = useRef<HTMLElement>(null);
    const {
        connectedProviders,
        connectSource,
        currentDraft,
        currentProviderCatalog,
        drafts,
        isSaving,
        provider,
        providerFields,
        providerOptions,
        selectProvider,
        setAuthMode,
        setBaseUrl,
        setConnectedProviders,
        sourceLabel,
        unsavedProviders,
        updateField,
        usesCustomServerSelector,
    } = useOnboardingDataSource({
        endpoint: ONBOARDING_DATA_SOURCES_ENDPOINT,
        language,
    });

    const restoreOnboarding = useCallback(async () => {
        setIsRestoring(true);
        setRestoreFailed(false);

        try {
            const [sourcesResponse, transcriptionResponse, speakersResponse] =
                await Promise.all([
                    fetch(ONBOARDING_DATA_SOURCES_ENDPOINT),
                    fetch("/api/settings/transcription"),
                    fetch("/api/speakers/profiles"),
                ]);

            if (
                !sourcesResponse.ok ||
                !transcriptionResponse.ok ||
                !speakersResponse.ok
            ) {
                throw new Error("Failed to load the current setup");
            }

            const sourcesPayload = (await sourcesResponse.json()) as {
                sources?: Array<{
                    authMode?: string;
                    connected?: boolean;
                    provider?: SourceProvider;
                }>;
            };
            const transcriptionPayload =
                (await transcriptionResponse.json()) as {
                    defaultTranscriptionProvider?: SourceProvider | null;
                };
            const speakersPayload = (await speakersResponse.json()) as {
                profiles?: Array<{
                    displayName?: string;
                    voiceprintRef?: string | null;
                }>;
            };
            const savedProvider =
                transcriptionPayload.defaultTranscriptionProvider;
            const savedSource = sourcesPayload.sources?.find(
                (source) => source.connected && source.provider,
            );
            const hasConnectedSource = Boolean(savedSource);
            const hasSpeaker = Boolean(speakersPayload.profiles?.length);

            setConnectedProviders(
                (sourcesPayload.sources ?? []).flatMap((source) =>
                    source.connected && source.provider
                        ? [source.provider]
                        : [],
                ),
            );
            setConnectedSource(
                savedSource?.provider
                    ? {
                          provider: savedSource.provider,
                          authMode: savedSource.authMode,
                      }
                    : null,
            );

            if (savedProvider && isDefaultTranscriptionSource(savedProvider)) {
                setDefaultTranscriptionSource(savedProvider);
                setSavedTranscription({ provider: savedProvider });
            }

            if (hasSpeaker) {
                const [profile] = speakersPayload.profiles ?? [];
                const saved = {
                    name: profile?.displayName?.trim() ?? "",
                    voiceprint: profile?.voiceprintRef?.trim() ?? "",
                };
                setSpeakerName(saved.name);
                setSpeakerVoiceprint(saved.voiceprint);
                setVoiceprintEdited(false);
                setSavedSpeaker(saved);
                setSpeakerState("saved");
            }

            if (!hasConnectedSource) {
                setActiveStep("source");
            } else if (!savedProvider) {
                setActiveStep("transcription");
            } else if (!hasSpeaker) {
                setActiveStep("speakers");
            } else {
                setActiveStep("finish");
            }
        } catch {
            setRestoreFailed(true);
        } finally {
            setIsRestoring(false);
        }
    }, [setConnectedProviders]);

    useEffect(() => {
        void restoreOnboarding();
    }, [restoreOnboarding]);

    useEffect(() => {
        if (isRestoring) {
            return;
        }

        const focusTargetByStep: Record<OnboardingStepId, string> = {
            source: "#source-secret, button[aria-pressed]:not([disabled])",
            transcription:
                'button[aria-checked="true"]:not([disabled]), button[aria-checked="false"]:not([disabled])',
            speakers: "#speaker-name",
            finish: 'fieldset[data-step-actions="finish"] button:not([disabled])',
        };
        const animationFrame = window.requestAnimationFrame(() => {
            stepPanelRef.current
                ?.querySelector<HTMLElement>(focusTargetByStep[activeStep])
                ?.focus({ preventScroll: activeStep === "source" });
        });

        return () => window.cancelAnimationFrame(animationFrame);
    }, [activeStep, isRestoring]);

    useEffect(() => {
        if (!finishError) {
            return;
        }

        const errorTargetByStep: Record<OnboardingStepId, string> = {
            source: "#source-secret",
            transcription: "button[aria-checked]:not([disabled])",
            speakers: "#speaker-name",
            finish: 'button[aria-describedby="onboarding-finish-error"]:not([disabled])',
        };
        stepPanelRef.current
            ?.querySelector<HTMLElement>(errorTargetByStep[activeStep])
            ?.focus();
    }, [activeStep, finishError]);

    const visibleStep = activeStep;
    const visibleStepIndex = getStepIndex(visibleStep);
    const selectedAuthModeLabel = getSourceAuthModeDisplayLabel(
        currentDraft.authMode,
        language,
    );
    const sourceServiceLabel = usesCustomServerSelector
        ? t("onboarding.source.serviceBySignIn")
        : currentDraft.baseUrl;
    // The server only accepts connected sources, so a draft cannot be chosen.
    const selectedDefaultTranscriptionSource =
        defaultTranscriptionSource &&
        connectedProviders.includes(defaultTranscriptionSource)
            ? defaultTranscriptionSource
            : null;
    // Compares the stored choice, not the selectable one: a saved source that
    // is no longer connected must not count as a change.
    const transcriptionChanged =
        (savedTranscription?.provider ?? null) !== defaultTranscriptionSource;
    const controlsLocked = isRestoring || isSaving || isFinishing;
    const stepTitle = (step: OnboardingStepId) =>
        t("onboarding.stepTitle", {
            step: getStepIndex(step) + 1,
            title: t(`onboarding.steps.${step}.title`),
        });
    const visibleStepTitle = stepTitle(visibleStep);

    const goToStep = (step: OnboardingStepId) => {
        if (controlsLocked) return;
        setFinishError(null);
        setActiveStep(step);
    };

    const saveSource = async (target: SourceProvider) => {
        if (!(await connectSource(target))) return false;
        setConnectedSource({
            provider: target,
            authMode: drafts[target].authMode,
        });
        return true;
    };

    const connectSourceAndContinue = async () => {
        setFinishError(null);
        // Without new credentials a returning user keeps the connected source.
        const needsSave =
            unsavedProviders.includes(provider) ||
            (!connectedSource && connectedProviders.length === 0);
        if (needsSave && !(await saveSource(provider))) {
            setFinishError(t("onboarding.source.connectFailed"));
            return;
        }
        setActiveStep("transcription");
    };

    const goBack = () => {
        const previousStep =
            ONBOARDING_STEPS[Math.max(visibleStepIndex - 1, 0)];
        goToStep(previousStep);
    };

    const saveTranscriptionDefaults = async (
        defaultTranscriptionProvider: DefaultTranscriptionSource | null,
    ) => {
        const response = await fetch("/api/settings/transcription", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                autoTranscribe:
                    defaultTranscriptionProvider !== "feishu-minutes",
                defaultTranscriptionLanguage:
                    defaultTranscriptionProvider === "feishu-minutes"
                        ? null
                        : language === "zh-CN"
                          ? "zh"
                          : "en",
                defaultTranscriptionProvider,
            }),
        });

        if (!response.ok) {
            throw new Error("Failed to save transcription defaults");
        }

        setSavedTranscription({ provider: defaultTranscriptionProvider });
    };

    const continueFromTranscription = async (skip: boolean) => {
        if (!skip && !selectedDefaultTranscriptionSource) {
            setFinishError(t("onboarding.transcription.required"));
            return;
        }

        setFinishError(null);
        setIsFinishing(true);
        try {
            await saveTranscriptionDefaults(
                skip ? null : selectedDefaultTranscriptionSource,
            );
            if (skip) {
                setDefaultTranscriptionSource(null);
            }
            setActiveStep("speakers");
        } catch {
            setFinishError(t("onboarding.transcription.saveFailed"));
        } finally {
            setIsFinishing(false);
        }
    };

    const saveSpeakerProfile = async () => {
        const trimmedName = speakerName.trim();
        if (!trimmedName || speakerState === "saved") {
            return;
        }

        setSpeakerState("saving");
        try {
            const response = await fetch("/api/speakers/profiles", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    displayName: trimmedName,
                    // Left out, the server keeps what an existing speaker of
                    // this name already has.
                    ...(voiceprintEdited
                        ? { voiceprintRef: speakerVoiceprint.trim() || null }
                        : {}),
                }),
            });

            if (!response.ok) {
                throw new Error("Failed to save the speaker profile");
            }

            const { profile } = (await response.json()) as {
                profile?: { voiceprintRef?: string | null };
            };
            const voiceprint = profile?.voiceprintRef?.trim() ?? "";
            setSavedSpeaker({ name: trimmedName, voiceprint });
            setSpeakerVoiceprint(voiceprint);
            setVoiceprintEdited(false);
            setSpeakerState("saved");
        } catch (error) {
            setSpeakerState("error");
            throw error;
        }
    };

    // The saved voice profile belongs to the saved name only.
    const knownVoiceprint = (name: string) =>
        savedSpeaker?.name === name.trim() ? savedSpeaker.voiceprint : "";

    const editSpeaker = (name: string, voiceprint: string, edited: boolean) => {
        setSpeakerName(name);
        setSpeakerVoiceprint(voiceprint);
        setVoiceprintEdited(edited);
        // Undoing an edit leaves nothing to save.
        setSpeakerState(
            savedSpeaker?.name === name.trim() &&
                savedSpeaker.voiceprint === voiceprint.trim()
                ? "saved"
                : "idle",
        );
    };

    const showSavedSpeaker = () =>
        editSpeaker(
            savedSpeaker?.name ?? "",
            savedSpeaker?.voiceprint ?? "",
            false,
        );

    const renameSpeaker = (name: string) => {
        if (voiceprintEdited && speakerVoiceprint.trim()) {
            editSpeaker(name, speakerVoiceprint, true);
            return;
        }
        editSpeaker(name, knownVoiceprint(name), false);
    };

    const continueFromSpeakers = async (skip: boolean) => {
        setFinishError(null);
        if (skip) {
            // Skipping drops the draft, not a speaker that is already saved.
            showSavedSpeaker();
            setActiveStep("finish");
            return;
        }

        if (!speakerName.trim()) {
            setFinishError(t("onboarding.speakers.required"));
            return;
        }

        setIsFinishing(true);
        try {
            await saveSpeakerProfile();
            setActiveStep("finish");
        } catch {
            setFinishError(t("onboarding.speakers.saveFailed"));
        } finally {
            setIsFinishing(false);
        }
    };

    const handleFinish = async () => {
        setFinishError(null);
        setIsFinishing(true);
        let errorKey = "onboarding.finish.confirmFailed";

        try {
            // The step bar can skip a step's own save button.
            for (const target of unsavedProviders) {
                if (await saveSource(target)) continue;
                selectProvider(target);
                setFinishError(t("onboarding.source.connectFailed"));
                setActiveStep("source");
                return;
            }
            if (transcriptionChanged) {
                errorKey = "onboarding.transcription.saveFailed";
                await saveTranscriptionDefaults(
                    selectedDefaultTranscriptionSource,
                );
            }
            if (speakerName.trim() && speakerState !== "saved") {
                errorKey = "onboarding.speakers.saveFailed";
                await saveSpeakerProfile();
            }
            errorKey = "onboarding.finish.confirmFailed";

            const responses = await Promise.all([
                fetch(ONBOARDING_DATA_SOURCES_ENDPOINT),
                fetch("/api/settings/transcription"),
                fetch("/api/speakers/profiles"),
            ]);
            if (responses.some((response) => !response.ok)) {
                throw new Error("Failed to confirm the setup");
            }

            if (onConnected) {
                onConnected();
                return;
            }

            navigateAndRefreshBrowserRoute(router, "/dashboard");
        } catch {
            setFinishError(t(errorKey));
        } finally {
            setIsFinishing(false);
        }
    };

    return (
        <main
            aria-busy={isRestoring || isSaving || isFinishing}
            aria-labelledby="onboarding-title"
            className="grid min-h-svh place-items-center bg-background px-8 pt-7 pb-20 text-foreground"
        >
            <Card
                hasNoPadding
                className="block min-h-96 w-full max-w-md box-border overflow-visible p-5 backdrop-blur-none"
            >
                <CardHeader className="gap-0 p-0">
                    <CardTitle
                        aria-level={1}
                        className="mb-1 text-sm text-foreground"
                        id="onboarding-title"
                        role="heading"
                    >
                        {t("onboarding.title")}
                    </CardTitle>
                    <CardDescription className="mb-3.5 text-xs leading-normal">
                        {t("onboarding.summary")}
                    </CardDescription>
                </CardHeader>
                <section
                    aria-busy={isRestoring || isSaving || isFinishing}
                    aria-describedby="onboarding-step-description"
                    aria-labelledby="onboarding-step-title"
                    className="overflow-hidden rounded-xl border border-border bg-background p-5"
                    ref={stepPanelRef}
                >
                    <nav aria-label={t("onboarding.stepNav")}>
                        <ol className="mb-3.5 flex list-none gap-1.5 p-0">
                            {ONBOARDING_STEPS.map((step, index) => {
                                const isActive = step === visibleStep;
                                const isDone = index < visibleStepIndex;

                                return (
                                    <li className="flex-1" key={step}>
                                        <Button
                                            aria-current={
                                                isActive ? "step" : undefined
                                            }
                                            aria-label={stepTitle(step)}
                                            className={cn(
                                                "flex h-1 w-full rounded-sm bg-muted p-0 hover:bg-muted disabled:cursor-not-allowed",
                                                (isDone || isActive) &&
                                                    "bg-primary hover:bg-primary/90",
                                            )}
                                            disabled={controlsLocked}
                                            onClick={() => goToStep(step)}
                                            size="xs"
                                            type="button"
                                            variant="ghost"
                                        />
                                    </li>
                                );
                            })}
                        </ol>
                    </nav>
                    <header className="grid auto-rows-min gap-0 p-0">
                        <CardTitle
                            aria-level={2}
                            role="heading"
                            className="mb-0.5 text-sm font-semibold text-foreground"
                            id="onboarding-step-title"
                        >
                            {visibleStepTitle}
                        </CardTitle>
                        <CardDescription
                            className="mb-3.5 text-xs text-muted-foreground"
                            id="onboarding-step-description"
                        >
                            {t(`onboarding.steps.${visibleStep}.hint`)}
                        </CardDescription>
                    </header>
                    <CardContent className="flex flex-col gap-3 p-0">
                        {isRestoring ? (
                            <output
                                aria-live="polite"
                                className="flex min-h-32 items-center justify-center gap-2 text-sm text-muted-foreground"
                            >
                                <Loader2
                                    aria-hidden="true"
                                    className="size-4 animate-spin"
                                />
                                {t("onboarding.restoring")}
                            </output>
                        ) : null}
                        {restoreFailed ? (
                            <Alert
                                aria-live="assertive"
                                density="compact"
                                variant="statusError"
                            >
                                <AlertDescription
                                    className="flex items-center justify-between gap-3"
                                    density="compact"
                                >
                                    <span>{t("onboarding.restoreFailed")}</span>
                                    <Button
                                        onClick={() => void restoreOnboarding()}
                                        size="sm"
                                        type="button"
                                        variant="outline"
                                    >
                                        {t("common.retry")}
                                    </Button>
                                </AlertDescription>
                            </Alert>
                        ) : null}
                        {finishError ? (
                            <Alert
                                aria-live="assertive"
                                density="compact"
                                id="onboarding-finish-error"
                                variant="statusError"
                            >
                                <AlertDescription density="compact">
                                    {finishError}
                                </AlertDescription>
                            </Alert>
                        ) : null}

                        {visibleStep === "source" ? (
                            <SourceStep
                                currentDraft={currentDraft}
                                currentProviderCatalog={currentProviderCatalog}
                                isConnecting={isSaving}
                                isSaving={controlsLocked}
                                language={language}
                                onNext={() => void connectSourceAndContinue()}
                                provider={provider}
                                providerFields={providerFields}
                                providerOptions={providerOptions}
                                selectedAuthModeLabel={selectedAuthModeLabel}
                                selectProvider={selectProvider}
                                setAuthMode={setAuthMode}
                                setBaseUrl={setBaseUrl}
                                sourceLabel={sourceLabel}
                                sourceServiceLabel={sourceServiceLabel}
                                updateField={updateField}
                                usesCustomServerSelector={
                                    usesCustomServerSelector
                                }
                            />
                        ) : null}

                        {visibleStep === "transcription" ? (
                            <TranscriptionStep
                                connectedProviders={connectedProviders}
                                defaultTranscriptionSource={
                                    selectedDefaultTranscriptionSource
                                }
                                isSaving={controlsLocked}
                                onBack={goBack}
                                onNext={() =>
                                    void continueFromTranscription(false)
                                }
                                onSkip={() =>
                                    void continueFromTranscription(true)
                                }
                                setDefaultTranscriptionSource={
                                    setDefaultTranscriptionSource
                                }
                            />
                        ) : null}

                        {visibleStep === "speakers" ? (
                            <SpeakersStep
                                isSaving={controlsLocked}
                                onBack={goBack}
                                onNext={() => void continueFromSpeakers(false)}
                                onSkip={() => void continueFromSpeakers(true)}
                                setSpeakerName={renameSpeaker}
                                setSpeakerVoiceprint={(value) =>
                                    editSpeaker(
                                        speakerName,
                                        value,
                                        // Judged against the name it is typed
                                        // for, so undoing it is no edit.
                                        value.trim() !==
                                            knownVoiceprint(speakerName),
                                    )
                                }
                                speakerName={speakerName}
                                speakerState={speakerState}
                                speakerVoiceprint={speakerVoiceprint}
                            />
                        ) : null}

                        {visibleStep === "finish" ? (
                            <FinishStep
                                connectedSource={connectedSource}
                                defaultTranscriptionSource={
                                    selectedDefaultTranscriptionSource
                                }
                                finishError={finishError}
                                isFinishing={isFinishing}
                                isSaving={controlsLocked}
                                onBack={goBack}
                                onFinish={() => void handleFinish()}
                                speakerName={speakerName}
                                speakerState={speakerState}
                                pendingSources={unsavedProviders}
                                transcriptionChanged={transcriptionChanged}
                            />
                        ) : null}
                    </CardContent>
                </section>
            </Card>
        </main>
    );
}

function SourceStep({
    currentDraft,
    currentProviderCatalog,
    isConnecting,
    isSaving,
    language,
    onBack,
    onNext,
    provider,
    providerFields,
    providerOptions,
    selectedAuthModeLabel,
    selectProvider,
    setAuthMode,
    setBaseUrl,
    sourceLabel,
    sourceServiceLabel,
    updateField,
    usesCustomServerSelector,
}: {
    currentDraft: { authMode: string; baseUrl: string };
    currentProviderCatalog: { authModes: string[] };
    isConnecting: boolean;
    isSaving: boolean;
    language: "zh-CN" | "en";
    onBack?: () => void;
    onNext: () => void;
    provider: SourceProvider;
    providerFields: Parameters<typeof DataSourceFieldControl>[0]["field"][];
    providerOptions: Array<{ label: string; provider: SourceProvider }>;
    selectedAuthModeLabel: string;
    selectProvider: (provider: string) => void;
    setAuthMode: (authMode: string) => void;
    setBaseUrl: (baseUrl: string) => void;
    sourceLabel: string;
    sourceServiceLabel: string;
    updateField: (
        field: Parameters<typeof DataSourceFieldControl>[0]["field"],
        value: string | boolean,
    ) => void;
    usesCustomServerSelector: boolean;
}) {
    const { t } = useLanguage();

    return (
        <>
            <Field
                className="gap-2"
                data-disabled={isSaving ? "true" : undefined}
                orientation="responsive"
            >
                <FieldContent className="min-w-0 gap-1">
                    <FieldLabel htmlFor="source-provider">
                        {t("onboarding.source.label")}
                    </FieldLabel>
                    <FieldDescription className="max-w-full text-xs">
                        {t("onboarding.source.hint")}
                    </FieldDescription>
                </FieldContent>
                <FieldControl className="min-w-0 flex-1">
                    <Select
                        aria-label={t("onboarding.source.label")}
                        disabled={isSaving}
                        id="source-provider"
                        onValueChange={selectProvider}
                        options={providerOptions.map((item) => ({
                            label: item.label,
                            value: item.provider,
                        }))}
                        value={provider}
                    />
                </FieldControl>
            </Field>

            <fieldset
                aria-label={t("onboarding.source.options")}
                className="mb-5 flex w-full flex-col items-stretch gap-2"
            >
                {providerOptions.map((item) => {
                    const isActive = item.provider === provider;

                    return (
                        <Button
                            aria-pressed={isActive}
                            className={cn(
                                "h-auto w-full justify-start gap-3 px-3.5 py-3 text-left whitespace-normal",
                                isActive && "border-transparent",
                            )}
                            disabled={isSaving}
                            key={item.provider}
                            onClick={() => selectProvider(item.provider)}
                            type="button"
                            variant="outline"
                        >
                            <span
                                aria-hidden="true"
                                className="inline-flex size-9 flex-none items-center justify-center overflow-hidden rounded-md border border-border bg-card text-foreground"
                            >
                                <Database aria-hidden="true" />
                            </span>
                            <span className="grid min-w-0 auto-rows-min gap-0">
                                <span className="text-sm font-semibold text-foreground">
                                    {item.label}
                                </span>
                                <span className="mt-0.5 text-xs font-medium text-muted-foreground">
                                    {isActive
                                        ? t("onboarding.source.optionActive")
                                        : t("onboarding.source.optionInactive")}
                                </span>
                            </span>
                        </Button>
                    );
                })}
            </fieldset>

            {currentProviderCatalog.authModes.length > 1 ? (
                <Field
                    className="gap-2"
                    data-disabled={isSaving ? "true" : undefined}
                    orientation="responsive"
                >
                    <FieldContent className="min-w-0 gap-1">
                        <FieldLabel>
                            {t("onboarding.source.authMode")}
                        </FieldLabel>
                        <FieldDescription className="max-w-full text-xs">
                            {t("onboarding.source.authModeHint")}
                        </FieldDescription>
                    </FieldContent>
                    <FieldControl className="min-w-0 flex-1">
                        <ToggleGroup
                            aria-label={t("onboarding.source.authMode")}
                            className="grid w-full grid-cols-2 items-stretch"
                            disabled={isSaving}
                            onValueChange={(mode) => {
                                if (mode) {
                                    setAuthMode(mode);
                                }
                            }}
                            spacing={2}
                            type="single"
                            value={currentDraft.authMode}
                            variant="outline"
                        >
                            {currentProviderCatalog.authModes.map((mode) => (
                                <ToggleGroupItem
                                    aria-pressed={
                                        currentDraft.authMode === mode
                                    }
                                    className="h-auto flex-col items-start justify-start px-3.5 py-3 text-left whitespace-normal"
                                    disabled={isSaving}
                                    key={mode}
                                    value={mode}
                                >
                                    <span>
                                        {getSourceAuthModeDisplayLabel(
                                            mode,
                                            language,
                                        )}
                                    </span>
                                    <span className="text-left">
                                        {t("onboarding.source.authModeHint")}
                                    </span>
                                </ToggleGroupItem>
                            ))}
                        </ToggleGroup>
                    </FieldControl>
                </Field>
            ) : (
                <dl className="m-0 flex min-h-8 items-baseline gap-2 border-b border-dashed border-border py-1.5">
                    <dt className="m-0 w-20 flex-none text-xs font-semibold text-muted-foreground">
                        {t("onboarding.source.authMode")}
                    </dt>
                    <dd className="m-0 min-w-0 flex-1 break-words text-xs font-medium text-foreground">
                        {selectedAuthModeLabel}
                    </dd>
                </dl>
            )}

            {!usesCustomServerSelector ? (
                <Field
                    className="gap-2"
                    data-disabled={isSaving ? "true" : undefined}
                    orientation="responsive"
                >
                    <FieldContent className="min-w-0 gap-1">
                        <FieldLabel htmlFor="source-base-url">
                            {t("onboarding.source.serviceAddress")}
                        </FieldLabel>
                        <FieldDescription className="max-w-full text-xs">
                            {t("onboarding.source.serviceAddressHint")}
                        </FieldDescription>
                    </FieldContent>
                    <FieldControl className="min-w-0 flex-1">
                        <Input
                            disabled={isSaving}
                            id="source-base-url"
                            onChange={(event) => setBaseUrl(event.target.value)}
                            value={currentDraft.baseUrl}
                        />
                    </FieldControl>
                </Field>
            ) : (
                <dl className="m-0 flex min-h-8 items-baseline gap-2 border-b border-dashed border-border py-1.5">
                    <dt className="m-0 w-20 flex-none text-xs font-semibold text-muted-foreground">
                        {t("onboarding.source.serviceAddress")}
                    </dt>
                    <dd className="m-0 min-w-0 flex-1 break-words text-xs font-medium text-foreground">
                        {sourceServiceLabel}
                    </dd>
                </dl>
            )}

            <div className="flex flex-col gap-0">
                {providerFields.map((field) => (
                    <DataSourceFieldControl
                        disabled={isSaving}
                        field={field}
                        fieldId={field.id}
                        key={field.id}
                        onValueChange={updateField}
                        variant="onboarding"
                    />
                ))}
            </div>

            <fieldset
                aria-label={t("onboarding.source.actions")}
                className="mt-3.5 flex justify-end gap-2"
            >
                {onBack ? (
                    <Button
                        disabled={isSaving}
                        onClick={onBack}
                        size="xs"
                        type="button"
                        variant="outline"
                    >
                        {t("onboarding.back")}
                    </Button>
                ) : null}
                <Button
                    disabled={isSaving}
                    onClick={onNext}
                    size="xs"
                    type="button"
                    variant="default"
                >
                    {isConnecting ? (
                        <Loader2 aria-hidden="true" className="animate-spin" />
                    ) : null}
                    {t(
                        isConnecting
                            ? "onboarding.source.connecting"
                            : "onboarding.next",
                    )}
                </Button>
            </fieldset>
            <dl className="m-0 flex min-h-8 items-baseline gap-2 border-b border-dashed border-border py-1.5">
                <dt className="m-0 w-20 flex-none text-xs font-semibold text-muted-foreground">
                    {t("onboarding.source.current")}
                </dt>
                <dd className="m-0 min-w-0 flex-1 break-words text-xs font-medium text-foreground">
                    {sourceLabel}
                </dd>
            </dl>
        </>
    );
}

export function TranscriptionStep({
    connectedProviders,
    defaultTranscriptionSource,
    isSaving,
    onBack,
    onNext,
    onSkip,
    setDefaultTranscriptionSource,
}: {
    connectedProviders: SourceProvider[];
    defaultTranscriptionSource: DefaultTranscriptionSource | null;
    isSaving: boolean;
    onBack: () => void;
    onNext: () => void;
    onSkip: () => void;
    setDefaultTranscriptionSource: (
        value: DefaultTranscriptionSource | null,
    ) => void;
}) {
    const { t } = useLanguage();
    const options = DEFAULT_TRANSCRIPTION_SOURCES.map((id) => {
        const connected = connectedProviders.includes(id);

        return {
            id,
            connected,
            statusLabel: `${t(`onboarding.transcription.${id}`)} · ${t(
                connected
                    ? "onboarding.transcription.connected"
                    : "onboarding.transcription.notConnected",
            )}`,
        };
    });

    return (
        <section aria-label={t("onboarding.transcription.section")}>
            <ToggleGroup
                aria-label={t("onboarding.transcription.sources")}
                className="w-full flex-col items-stretch"
                disabled={isSaving}
                onValueChange={(value) => {
                    if (isSaving) {
                        return;
                    }

                    if (!value) {
                        setDefaultTranscriptionSource(null);
                        return;
                    }

                    const selectedOption = options.find(
                        (option) => option.id === value,
                    );
                    if (!selectedOption?.connected) {
                        return;
                    }

                    setDefaultTranscriptionSource(selectedOption.id);
                }}
                orientation="vertical"
                role="group"
                spacing={1.5}
                type="single"
                value={defaultTranscriptionSource ?? ""}
                variant="outline"
            >
                {options.map((option) => {
                    const isActive = option.id === defaultTranscriptionSource;

                    return (
                        <ToggleGroupItem
                            aria-label={option.statusLabel}
                            aria-disabled={isSaving || !option.connected}
                            aria-pressed={isActive}
                            className="h-auto w-full justify-start py-2 text-left whitespace-normal data-[state=on]:border-primary data-[state=on]:bg-primary/5 data-[state=on]:text-foreground"
                            disabled={isSaving || !option.connected}
                            key={option.id}
                            value={option.id}
                        >
                            <span
                                aria-hidden="true"
                                className={cn(
                                    "size-5 flex-none rounded",
                                    option.id === "dingtalk-a1"
                                        ? "bg-primary"
                                        : "bg-muted",
                                )}
                            />
                            {option.statusLabel}
                        </ToggleGroupItem>
                    );
                })}
            </ToggleGroup>
            {options.some((option) => !option.connected) ? (
                <div className="mt-2 text-xs text-muted-foreground">
                    {t("onboarding.transcription.connectFirst")}
                </div>
            ) : null}
            <fieldset
                aria-label={t("onboarding.transcription.actions")}
                className="mt-3.5 flex justify-end gap-2"
            >
                <Button
                    disabled={isSaving}
                    onClick={onBack}
                    size="xs"
                    type="button"
                    variant="outline"
                >
                    {t("onboarding.back")}
                </Button>
                <Button
                    disabled={isSaving}
                    onClick={onSkip}
                    size="xs"
                    type="button"
                    variant="outline"
                >
                    {t("onboarding.skip")}
                </Button>
                <Button
                    disabled={isSaving}
                    onClick={onNext}
                    size="xs"
                    type="button"
                    variant="default"
                >
                    {t("onboarding.next")}
                </Button>
            </fieldset>
        </section>
    );
}

export function SpeakersStep({
    isSaving,
    onBack,
    onNext,
    onSkip,
    setSpeakerName,
    setSpeakerVoiceprint,
    speakerName,
    speakerState,
    speakerVoiceprint,
}: {
    isSaving: boolean;
    onBack: () => void;
    onNext: () => void;
    onSkip: () => void;
    setSpeakerName: (value: string) => void;
    setSpeakerVoiceprint: (value: string) => void;
    speakerName: string;
    speakerState: "idle" | "saving" | "saved" | "error";
    speakerVoiceprint: string;
}) {
    const { t } = useLanguage();

    return (
        <>
            <section
                aria-labelledby="speaker-profile-title"
                className="mb-5 flex w-full flex-col items-stretch gap-2"
            >
                <Card
                    hasNoPadding
                    className="flex-row items-center gap-3 border-primary/50 bg-primary/10 p-3.5"
                >
                    <span
                        aria-hidden="true"
                        className="inline-flex size-9 flex-none items-center justify-center overflow-hidden rounded-md border border-border bg-card text-foreground"
                    >
                        <UserRound />
                    </span>
                    <CardHeader className="min-w-0 gap-0 p-0">
                        <CardTitle
                            aria-level={3}
                            className="text-sm text-foreground"
                            id="speaker-profile-title"
                            role="heading"
                        >
                            {t("onboarding.speakers.first")}
                        </CardTitle>
                        <CardDescription className="mt-0.5 text-xs font-medium">
                            {t("onboarding.speakers.firstHint")}
                        </CardDescription>
                    </CardHeader>
                </Card>
            </section>
            <Field
                className="gap-2"
                data-disabled={
                    isSaving || speakerState === "saving" ? "true" : undefined
                }
                orientation="responsive"
            >
                <FieldContent className="min-w-0 gap-1">
                    <FieldLabel htmlFor="speaker-name">
                        {t("onboarding.speakers.name")}
                    </FieldLabel>
                    <FieldDescription className="max-w-full text-xs">
                        {t("onboarding.speakers.nameHint")}
                    </FieldDescription>
                </FieldContent>
                <FieldControl className="min-w-0 flex-1">
                    <Input
                        disabled={isSaving || speakerState === "saving"}
                        id="speaker-name"
                        onChange={(event) => setSpeakerName(event.target.value)}
                        placeholder={t("onboarding.speakers.namePlaceholder")}
                        value={speakerName}
                    />
                </FieldControl>
            </Field>
            <Field
                className="gap-2"
                data-disabled={
                    isSaving || speakerState === "saving" ? "true" : undefined
                }
                orientation="responsive"
            >
                <FieldContent className="min-w-0 gap-1">
                    <FieldLabel htmlFor="speaker-voiceprint">
                        {t("onboarding.speakers.voiceprint")}
                    </FieldLabel>
                    <FieldDescription className="max-w-full text-xs">
                        {t("onboarding.speakers.voiceprintHint")}
                    </FieldDescription>
                </FieldContent>
                <FieldControl className="min-w-0 flex-1">
                    <Input
                        disabled={isSaving || speakerState === "saving"}
                        id="speaker-voiceprint"
                        onChange={(event) =>
                            setSpeakerVoiceprint(event.target.value)
                        }
                        placeholder="voiceprint-local-1"
                        value={speakerVoiceprint}
                    />
                </FieldControl>
            </Field>
            <dl className="m-0 flex min-h-8 items-baseline gap-2 border-b border-dashed border-border py-1.5">
                <dt className="m-0 w-20 flex-none text-xs font-semibold text-muted-foreground">
                    {t("onboarding.speakers.status")}
                </dt>
                <dd className="m-0 min-w-0 flex-1 break-words text-xs font-medium text-foreground">
                    {speakerName.trim()
                        ? t(
                              speakerState === "saved"
                                  ? "onboarding.speakers.created"
                                  : "onboarding.speakers.willCreate",
                              { name: speakerName.trim() },
                          )
                        : t("onboarding.speakers.empty")}
                </dd>
            </dl>
            <fieldset
                aria-label={t("onboarding.speakers.actions")}
                className="mt-3.5 flex justify-end gap-2"
            >
                <Button
                    disabled={isSaving || speakerState === "saving"}
                    onClick={onBack}
                    size="xs"
                    type="button"
                    variant="outline"
                >
                    {t("onboarding.back")}
                </Button>
                <Button
                    disabled={isSaving || speakerState === "saving"}
                    onClick={onSkip}
                    size="xs"
                    type="button"
                    variant="outline"
                >
                    {t("onboarding.skip")}
                </Button>
                <Button
                    disabled={isSaving || speakerState === "saving"}
                    onClick={onNext}
                    size="xs"
                    type="button"
                    variant="default"
                >
                    {speakerState === "saving" ? (
                        <Loader2 aria-hidden="true" className="animate-spin" />
                    ) : null}
                    {t(
                        speakerState === "saving"
                            ? "onboarding.speakers.saving"
                            : "onboarding.speakers.save",
                    )}
                </Button>
            </fieldset>
        </>
    );
}

export function FinishStep({
    connectedSource,
    defaultTranscriptionSource,
    finishError,
    isFinishing,
    isSaving,
    onBack,
    onFinish,
    speakerName,
    pendingSources,
    speakerState,
    transcriptionChanged,
}: {
    connectedSource: ConnectedSource | null;
    defaultTranscriptionSource: DefaultTranscriptionSource | null;
    finishError: string | null;
    isFinishing: boolean;
    isSaving: boolean;
    onBack: () => void;
    onFinish: () => void;
    speakerName: string;
    speakerState: "idle" | "saving" | "saved" | "error";
    /** Sources whose credentials were typed but not saved yet. */
    pendingSources: SourceProvider[];
    transcriptionChanged: boolean;
}) {
    const { language, t } = useLanguage();
    const notConnected = t("onboarding.finish.notConnected");

    return (
        <>
            <section
                aria-label={t("onboarding.finish.summary")}
                className="mb-5 flex flex-col gap-2"
            >
                <dl className="m-0 flex min-h-8 items-baseline gap-2 border-b border-dashed border-border py-1.5">
                    <dt className="m-0 w-20 flex-none text-xs font-semibold text-muted-foreground">
                        {t("onboarding.finish.source")}
                    </dt>
                    <dd className="m-0 min-w-0 flex-1 break-words text-xs font-medium text-foreground">
                        {connectedSource
                            ? getSourceProviderLabel(
                                  connectedSource.provider,
                                  language,
                              )
                            : notConnected}
                        {pendingSources.map((source) => (
                            <span className="block" key={source}>
                                {getSourceProviderLabel(source, language)}
                                {t("onboarding.finish.pending")}
                            </span>
                        ))}
                    </dd>
                </dl>
                <dl className="m-0 flex min-h-8 items-baseline gap-2 border-b border-dashed border-border py-1.5">
                    <dt className="m-0 w-20 flex-none text-xs font-semibold text-muted-foreground">
                        {t("onboarding.finish.auth")}
                    </dt>
                    <dd className="m-0 min-w-0 flex-1 break-words text-xs font-medium text-foreground">
                        {connectedSource?.authMode
                            ? getSourceAuthModeDisplayLabel(
                                  connectedSource.authMode,
                                  language,
                              )
                            : notConnected}
                    </dd>
                </dl>
                <dl
                    aria-live="polite"
                    className="m-0 flex min-h-8 items-baseline gap-2 border-b border-dashed border-border py-1.5"
                >
                    <dt className="m-0 w-20 flex-none text-xs font-semibold text-muted-foreground">
                        {t("onboarding.finish.transcription")}
                    </dt>
                    <dd className="m-0 min-w-0 flex-1 break-words text-xs font-medium text-foreground">
                        {t(
                            defaultTranscriptionSource
                                ? `onboarding.transcription.${defaultTranscriptionSource}`
                                : "onboarding.finish.notSelected",
                        )}
                        {transcriptionChanged || defaultTranscriptionSource ? (
                            <span className="sr-only">
                                {t(
                                    transcriptionChanged
                                        ? "onboarding.finish.pending"
                                        : "onboarding.finish.saved",
                                )}
                            </span>
                        ) : null}
                    </dd>
                </dl>
                <dl
                    aria-live="polite"
                    className="m-0 flex min-h-8 items-baseline gap-2 border-b border-dashed border-border py-1.5"
                >
                    <dt className="m-0 w-20 flex-none text-xs font-semibold text-muted-foreground">
                        {t("onboarding.finish.speaker")}
                    </dt>
                    <dd className="m-0 min-w-0 flex-1 break-words text-xs font-medium text-foreground">
                        {speakerName.trim()
                            ? speakerName.trim()
                            : t("onboarding.finish.noProfile")}
                        {speakerName.trim() ? (
                            <span className="sr-only">
                                {t(
                                    speakerState === "saved"
                                        ? "onboarding.finish.saved"
                                        : speakerState === "saving"
                                          ? "onboarding.finish.saving"
                                          : speakerState === "error"
                                            ? "onboarding.finish.failed"
                                            : "onboarding.finish.pending",
                                )}
                            </span>
                        ) : null}
                    </dd>
                </dl>
            </section>
            <fieldset
                aria-label={t("onboarding.finish.actions")}
                data-step-actions="finish"
                className="mt-3.5 flex justify-end gap-2"
            >
                <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={isSaving}
                    onClick={onBack}
                >
                    {t("onboarding.back")}
                </Button>
                <Button
                    type="button"
                    variant="default"
                    size="xs"
                    disabled={isSaving || isFinishing}
                    aria-busy={isSaving || isFinishing}
                    aria-describedby={
                        finishError ? "onboarding-finish-error" : undefined
                    }
                    onClick={onFinish}
                >
                    {isSaving || isFinishing ? (
                        <Loader2 aria-hidden="true" className="animate-spin" />
                    ) : (
                        <CheckCircle2 aria-hidden="true" />
                    )}
                    {t(
                        isSaving || isFinishing
                            ? "onboarding.finish.submitting"
                            : "onboarding.finish.submit",
                    )}
                </Button>
            </fieldset>
        </>
    );
}
