"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { useOnboardingDataSource } from "@/features/data-sources/use-onboarding-data-source";
import {
    canSeedTranscriptionSettings,
    getTranscriptionDefaultsUpdate,
} from "@/features/onboarding/transcription-defaults";
import type { SourceProvider } from "@/lib/data-sources/catalog";
import {
    navigateAndRefreshBrowserRoute,
    useBrowserRouteController,
} from "@/lib/platform/browser-router";
import type { TranscriptionSettings } from "@/services/transcription-settings";

const ONBOARDING_DATA_SOURCES_ENDPOINT = "/api/data-sources";

export const ONBOARDING_STEPS = [
    "source",
    "transcription",
    "speakers",
    "finish",
] as const;

export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number];
export type ConnectedSource = { provider: SourceProvider; authMode?: string };
export type DefaultTranscriptionSource =
    | "dingtalk-a1"
    | "ticnote"
    | "feishu-minutes";

export const DEFAULT_TRANSCRIPTION_SOURCES = [
    "dingtalk-a1",
    "ticnote",
    "feishu-minutes",
] as const satisfies readonly DefaultTranscriptionSource[];

function isDefaultTranscriptionSource(
    provider: SourceProvider,
): provider is DefaultTranscriptionSource {
    return DEFAULT_TRANSCRIPTION_SOURCES.some((id) => id === provider);
}

export function getStepIndex(step: OnboardingStepId) {
    return ONBOARDING_STEPS.indexOf(step);
}

export type SpeakerSaveState = "idle" | "saving" | "saved" | "error";

/** First-run setup: restores what is stored, then saves step by step. */
export function useOnboarding(onConnected?: () => void) {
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
    const [speakerState, setSpeakerState] = useState<SpeakerSaveState>("idle");
    const [finishError, setFinishError] = useState<string | null>(null);
    const [isFinishing, setIsFinishing] = useState(false);
    // What the server has, to tell unsaved edits apart.
    const [savedTranscriptionSource, setSavedTranscriptionSource] =
        useState<DefaultTranscriptionSource | null>(null);
    const [canSeedTranscription, setCanSeedTranscription] = useState(false);
    const [savedSpeaker, setSavedSpeaker] = useState<{
        name: string;
        voiceprint: string;
    } | null>(null);
    const stepPanelRef = useRef<HTMLElement>(null);
    const source = useOnboardingDataSource({
        endpoint: ONBOARDING_DATA_SOURCES_ENDPOINT,
        language,
    });
    const {
        connectedProviders,
        connectSource,
        drafts,
        isSaving,
        provider,
        selectProvider,
        setConnectedProviders,
        unsavedProviders,
    } = source;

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
                (await transcriptionResponse.json()) as Partial<TranscriptionSettings>;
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
                setSavedTranscriptionSource(savedProvider);
            }
            setCanSeedTranscription(
                canSeedTranscriptionSettings(
                    transcriptionPayload,
                    hasConnectedSource,
                ),
            );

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
            source: '#source-secret, button[aria-checked="true"]:not([disabled])',
            transcription:
                'button[aria-checked="true"]:not([disabled]), button[aria-checked="false"]:not([disabled])',
            speakers: "#speaker-name",
            finish: '[data-step-actions="finish"] button:not([disabled])',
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

    // The server only accepts connected sources, so a draft cannot be chosen.
    const selectedDefaultTranscriptionSource =
        defaultTranscriptionSource &&
        connectedProviders.includes(defaultTranscriptionSource)
            ? defaultTranscriptionSource
            : null;
    // Compares the stored choice, not the selectable one: a saved source that
    // is no longer connected must not count as a change.
    const transcriptionChanged =
        savedTranscriptionSource !== defaultTranscriptionSource;
    const controlsLocked = isRestoring || isSaving || isFinishing;
    const stepTitle = (step: OnboardingStepId) =>
        t("onboarding.stepTitle", {
            step: getStepIndex(step) + 1,
            title: t(`onboarding.steps.${step}.title`),
        });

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

    const goBack = () =>
        goToStep(ONBOARDING_STEPS[Math.max(getStepIndex(activeStep) - 1, 0)]);

    const saveTranscriptionDefaults = async (
        choice: DefaultTranscriptionSource | null,
    ) => {
        const update = getTranscriptionDefaultsUpdate({
            canSeed: canSeedTranscription,
            language,
            provider: choice,
            savedProvider: savedTranscriptionSource,
        });
        if (!update) return;

        const response = await fetch("/api/settings/transcription", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(update),
        });
        if (!response.ok) {
            throw new Error("Failed to save transcription defaults");
        }

        setSavedTranscriptionSource(choice);
    };

    const continueFromTranscription = async (skip: boolean) => {
        if (!skip && !selectedDefaultTranscriptionSource) {
            setFinishError(t("onboarding.transcription.required"));
            return;
        }

        setFinishError(null);
        setIsFinishing(true);
        try {
            // Skipping keeps what is stored, and drops an unsaved choice.
            const choice = skip
                ? savedTranscriptionSource
                : selectedDefaultTranscriptionSource;
            await saveTranscriptionDefaults(choice);
            setDefaultTranscriptionSource(choice);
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

    return {
        activeStep,
        connectedSource,
        connectSourceAndContinue,
        continueFromSpeakers,
        continueFromTranscription,
        controlsLocked,
        defaultTranscriptionSource: selectedDefaultTranscriptionSource,
        finishError,
        goBack,
        goToStep,
        handleFinish,
        isFinishing,
        isRestoring,
        renameSpeaker,
        restoreFailed,
        restoreOnboarding,
        setDefaultTranscriptionSource,
        setSpeakerVoiceprint: (value: string) =>
            // Judged against the name it is typed for, so undoing it is no edit.
            editSpeaker(
                speakerName,
                value,
                value.trim() !== knownVoiceprint(speakerName),
            ),
        source,
        speakerName,
        speakerState,
        speakerVoiceprint,
        stepPanelRef,
        stepTitle,
        transcriptionChanged,
    };
}
