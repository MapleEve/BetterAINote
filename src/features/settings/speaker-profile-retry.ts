/** The profile was stored, but a follow-up step still has to run. */
type SpeakerProfileRetryDescriptor =
    | { mutation: "create"; profileId: string }
    | { mutation: "update"; profileId: string }
    | { mutation: "delete"; profileId: string };

export type FailedSpeakerProfileOperation =
    | {
          mutation: "create";
          retry: Extract<SpeakerProfileRetryDescriptor, { mutation: "create" }>;
      }
    | {
          mutation: "update";
          retry: Extract<SpeakerProfileRetryDescriptor, { mutation: "update" }>;
      }
    | {
          mutation: "delete";
          retry: Extract<SpeakerProfileRetryDescriptor, { mutation: "delete" }>;
      };

const committedWriteFollowupFailureCode =
    "SPEAKER_PROFILE_WRITE_COMMITTED_INDEX_FOLLOWUP_FAILED";

export function readCommittedWriteFollowupFailure(
    data: unknown,
): FailedSpeakerProfileOperation | null {
    if (!data || typeof data !== "object") {
        return null;
    }

    const response = data as Record<string, unknown>;
    const retry = response.retry;
    if (
        response.code !== committedWriteFollowupFailureCode ||
        !retry ||
        typeof retry !== "object"
    ) {
        return null;
    }

    const descriptor = retry as Record<string, unknown>;
    if (typeof descriptor.profileId !== "string" || !descriptor.profileId) {
        return null;
    }

    switch (descriptor.mutation) {
        case "create":
            return {
                mutation: "create",
                retry: {
                    mutation: "create",
                    profileId: descriptor.profileId,
                },
            };
        case "update":
            return {
                mutation: "update",
                retry: {
                    mutation: "update",
                    profileId: descriptor.profileId,
                },
            };
        case "delete":
            return {
                mutation: "delete",
                retry: {
                    mutation: "delete",
                    profileId: descriptor.profileId,
                },
            };
        default:
            return null;
    }
}
