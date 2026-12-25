"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLanguage } from "@/components/language-provider";
import { useOnboardingDataSource } from "@/features/data-sources/use-onboarding-data-source";
import type { SourceProvider } from "@/lib/data-sources/catalog";
import {
    navigateAndRefreshBrowserRoute,
    useBrowserRouteController,
} from "@/lib/platform/browser-router";

const ONBOARDING_DATA_SOURCES_ENDPOINT = "/api/data-sources";

export const ONBOARDING_STEPS = ["source", "speakers", "finish"] as const;

export type OnboardingStepId = (typeof ONBOARDING_STEPS)[number];
export type ConnectedSource = { provider: SourceProvider; authMode?: string };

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
    const [speakerName, setSpeakerName] = useState("");
    const [speakerVoiceprint, setSpeakerVoiceprint] = useState("");
    const [voiceprintEdited, setVoiceprintEdited] = useState(false);
    const [speakerState, setSpeakerState] = useState<SpeakerSaveState>("idle");
    const [finishError, setFinishError] = useState<string | null>(null);
    const [isFinishing, setIsFinishing] = useState(false);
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
            const [sourcesResponse, speakersResponse] = await Promise.all([
                fetch(ONBOARDING_DATA_SOURCES_ENDPOINT),
                fetch("/api/speakers/profiles"),
            ]);

            if (!sourcesResponse.ok || !speakersResponse.ok) {
                throw new Error("Failed to load the current setup");
            }

            const sourcesPayload = (await sourcesResponse.json()) as {
                sources?: Array<{
                    authMode?: string;
                    connected?: boolean;
                    provider?: SourceProvider;
                }>;
            };
            const speakersPayload = (await speakersResponse.json()) as {
                profiles?: Array<{
                    displayName?: string;
                    voiceprintRef?: string | null;
                }>;
            };
            const savedSource = sourcesPayload.sources?.find(
                (item) => item.connected && item.provider,
            );
            const hasConnectedSource = Boolean(savedSource);
            const hasSpeaker = Boolean(speakersPayload.profiles?.length);

            setConnectedProviders(
                (sourcesPayload.sources ?? []).flatMap((item) =>
                    item.connected && item.provider ? [item.provider] : [],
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
            speakers: "#speaker-name",
            finish: 'button[aria-describedby="onboarding-finish-error"]:not([disabled])',
        };
        stepPanelRef.current
            ?.querySelector<HTMLElement>(errorTargetByStep[activeStep])
            ?.focus();
    }, [activeStep, finishError]);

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
        setActiveStep("speakers");
    };

    const goBack = () =>
        goToStep(ONBOARDING_STEPS[Math.max(getStepIndex(activeStep) - 1, 0)]);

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
            if (speakerName.trim() && speakerState !== "saved") {
                errorKey = "onboarding.speakers.saveFailed";
                await saveSpeakerProfile();
            }
            errorKey = "onboarding.finish.confirmFailed";

            const responses = await Promise.all([
                fetch(ONBOARDING_DATA_SOURCES_ENDPOINT),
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
        controlsLocked,
        finishError,
        goBack,
        goToStep,
        handleFinish,
        isFinishing,
        isRestoring,
        renameSpeaker,
        restoreFailed,
        restoreOnboarding,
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
    };
}
