export interface SpeakerReviewProfile {
    id: string;
    displayName: string;
    voiceprintRef: string | null;
    hasVoiceprint: boolean;
}

export interface SpeakerReviewSample {
    startMs: number | null;
    endMs: number | null;
    text?: string | null;
}

export interface SpeakerReviewSuggestion {
    profileId: string | null;
    name: string;
    voiceprintRef: string;
    /** Raw score from the voice service. It is not a percentage. */
    similarity: number | null;
}

export interface SpeakerReviewSpeaker {
    rawLabel: string;
    matchedProfileId: string | null;
    matchedProfileName: string | null;
    hasVoiceprint: boolean;
    transcriptName: string | null;
    sampleSegments: SpeakerReviewSample[];
    hasPlayableSample: boolean;
    segmentCount: number;
    totalDurationMs: number | null;
    suggestion: SpeakerReviewSuggestion | null;
}

export interface SpeakerReview {
    speakers: SpeakerReviewSpeaker[];
    profiles: SpeakerReviewProfile[];
    canEnrollVoiceprint: boolean;
}

export interface SpeakerReviewUpdate {
    rawLabels: string[];
    profileId?: string | null;
    profileName?: string;
    voiceprintRef?: string;
    dismissSuggestion?: boolean;
    enrollVoiceprint?: boolean;
}

export class SpeakerReviewError extends Error {
    constructor(public readonly voiceprintUnavailable: boolean) {
        super("Speaker review request failed");
        this.name = "SpeakerReviewError";
    }
}

async function readJson(response: Response) {
    try {
        return (await response.json()) as Record<string, unknown>;
    } catch {
        return {};
    }
}

export async function getSpeakerReview(
    recordingId: string,
    signal?: AbortSignal,
): Promise<SpeakerReview> {
    const response = await fetch(`/api/recordings/${recordingId}/speakers`, {
        cache: "no-store",
        signal,
    });
    if (!response.ok) {
        throw new SpeakerReviewError(false);
    }

    const data = await readJson(response);
    return {
        speakers: (data.speakers as SpeakerReviewSpeaker[] | undefined) ?? [],
        profiles: (data.profiles as SpeakerReviewProfile[] | undefined) ?? [],
        canEnrollVoiceprint: data.canEnrollVoiceprint === true,
    };
}

/** Saves one change and returns the speaker map the transcript now uses. */
export async function updateSpeakerReview(
    recordingId: string,
    update: SpeakerReviewUpdate,
): Promise<Record<string, string>> {
    const response = await fetch(`/api/recordings/${recordingId}/speakers`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(update),
    });
    const data = await readJson(response);
    if (!response.ok) {
        throw new SpeakerReviewError(data.code === "VOICEPRINT_UNAVAILABLE");
    }
    return (data.speakerMap as Record<string, string> | undefined) ?? {};
}

/** One row: every label linked to the same saved speaker is one person. */
export interface SpeakerGroup {
    id: string;
    speakers: SpeakerReviewSpeaker[];
    rawLabels: string[];
    name: string;
    profileId: string | null;
    /** False when the transcript still shows another name for a label. */
    isInTranscript: boolean;
    hasVoiceprint: boolean;
    segmentCount: number;
    totalDurationMs: number | null;
    share: number;
    suggestion: SpeakerReviewSuggestion | null;
}

function sumDurations(speakers: SpeakerReviewSpeaker[]) {
    let total = 0;
    for (const speaker of speakers) {
        if (speaker.totalDurationMs == null) return null;
        total += speaker.totalDurationMs;
    }
    return total;
}

export function getSpeakerShare(
    part: SpeakerReviewSpeaker[],
    all: SpeakerReviewSpeaker[],
) {
    const partDuration = sumDurations(part);
    const totalDuration = sumDurations(all);
    if (partDuration != null && totalDuration) {
        return Math.round((partDuration / totalDuration) * 100);
    }

    const countSegments = (speakers: SpeakerReviewSpeaker[]) =>
        speakers.reduce((total, speaker) => total + speaker.segmentCount, 0);
    const totalSegments = countSegments(all);
    return totalSegments
        ? Math.round((countSegments(part) / totalSegments) * 100)
        : 0;
}

export function groupSpeakers(speakers: SpeakerReviewSpeaker[]) {
    const byId = new Map<string, SpeakerReviewSpeaker[]>();
    for (const speaker of speakers) {
        const id = speaker.matchedProfileId
            ? `profile:${speaker.matchedProfileId}`
            : `label:${speaker.rawLabel}`;
        byId.set(id, [...(byId.get(id) ?? []), speaker]);
    }

    return Array.from(byId, ([id, members]): SpeakerGroup => {
        const [first] = members;
        return {
            id,
            speakers: members,
            rawLabels: members.map((speaker) => speaker.rawLabel),
            name:
                first.matchedProfileName ??
                (first.suggestion ? null : first.transcriptName) ??
                first.rawLabel,
            profileId: first.matchedProfileId,
            isInTranscript: members.every(
                (speaker) =>
                    speaker.transcriptName === speaker.matchedProfileName,
            ),
            hasVoiceprint: first.hasVoiceprint,
            segmentCount: members.reduce(
                (total, speaker) => total + speaker.segmentCount,
                0,
            ),
            totalDurationMs: sumDurations(members),
            share: getSpeakerShare(members, speakers),
            suggestion: first.suggestion,
        };
    }).sort((left, right) => right.segmentCount - left.segmentCount);
}

export interface SpeakerMergeCandidate {
    id: string;
    source: SpeakerGroup;
    target: SpeakerGroup;
    /** The name both rows will have. */
    name: string;
    update: SpeakerReviewUpdate;
}

/** Rows the voice service recognized as the same person but are still apart. */
export function findMergeCandidates(
    groups: SpeakerGroup[],
    profiles: SpeakerReviewProfile[],
): SpeakerMergeCandidate[] {
    const refByProfile = new Map(
        profiles.map((profile) => [profile.id, profile.voiceprintRef]),
    );
    const byVoiceprint = new Map<string, SpeakerGroup[]>();
    for (const group of groups) {
        const ref = group.profileId
            ? refByProfile.get(group.profileId)
            : group.suggestion?.voiceprintRef;
        if (ref) {
            byVoiceprint.set(ref, [...(byVoiceprint.get(ref) ?? []), group]);
        }
    }

    return Array.from(byVoiceprint.values()).flatMap((matches) => {
        const target = matches.find((group) => group.profileId) ?? matches[0];
        return matches
            .filter((group) => group !== target)
            .map((source): SpeakerMergeCandidate => {
                const base = {
                    id: `${source.id}>${target.id}`,
                    source,
                    target,
                };
                if (target.profileId) {
                    return {
                        ...base,
                        name: target.name,
                        update: {
                            rawLabels: source.rawLabels,
                            profileId: target.profileId,
                        },
                    };
                }

                const suggestion = target.suggestion;
                return {
                    ...base,
                    name: suggestion?.name ?? target.name,
                    update: {
                        rawLabels: [...target.rawLabels, ...source.rawLabels],
                        ...(suggestion
                            ? buildSuggestionLink(suggestion)
                            : { profileName: target.name }),
                    },
                };
            });
    });
}

export function buildSuggestionLink(suggestion: SpeakerReviewSuggestion) {
    return suggestion.profileId
        ? { profileId: suggestion.profileId }
        : {
              profileName: suggestion.name,
              voiceprintRef: suggestion.voiceprintRef,
          };
}

export function findProfileByName(
    profiles: SpeakerReviewProfile[],
    name: string,
) {
    return profiles.find((profile) => profile.displayName === name.trim());
}

export function formatSpeakerDuration(valueMs: number) {
    const totalSeconds = Math.round(valueMs / 1000);
    const pad = (value: number) => value.toString().padStart(2, "0");
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const clock = `${pad(minutes)}:${pad(totalSeconds % 60)}`;
    return hours > 0 ? `${hours}:${clock}` : clock;
}
