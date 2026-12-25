import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSessionMock, unauthorizedMock } = vi.hoisted(() => ({
    getSessionMock: vi.fn(),
    unauthorizedMock: vi.fn(() => {
        throw new Error("NEXT_HTTP_ERROR_FALLBACK;401");
    }),
}));

vi.mock("next/headers", () => ({
    headers: vi.fn(async () => new Headers()),
}));

vi.mock("next/navigation", () => ({
    unauthorized: unauthorizedMock,
}));

vi.mock("@/lib/auth", () => ({
    auth: {
        api: {
            getSession: getSessionMock,
        },
    },
}));

import { requireAuth } from "@/lib/auth-server";

describe("Trimmed product surface", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("fails closed with 401 unauthorized instead of redirecting to deleted /login", async () => {
        getSessionMock.mockResolvedValueOnce(null);

        await expect(requireAuth()).rejects.toThrow("401");
        expect(unauthorizedMock).toHaveBeenCalledOnce();

        const session = {
            session: { id: "desktop", userId: "local-desktop-user" },
            user: {
                id: "local-desktop-user",
                email: "desktop@local.betterainote.test",
                name: "本地工作空间",
            },
        };
        getSessionMock.mockResolvedValueOnce(session);
        await expect(requireAuth()).resolves.toEqual(session);
    });

    it("removes legacy standalone web routes and components from the repository", () => {
        const legacyWebPaths = [
            "src/app/(auth)",
            "src/app/(app)/recordings",
            "src/app/(app)/settings",
            "src/components/app-route-shell.tsx",
            "src/components/ui/alert.tsx",
            "src/components/ui/alert.module.css",
            "src/features/auth",
            "src/features/recordings/workstation.tsx",
            "src/features/recordings/components/source-report-panel.tsx",
            "src/features/recordings/components/transcription-section.tsx",
            "src/features/recordings/components/transcription-skeletons.tsx",
            "src/features/settings/components/settings-page-content.tsx",
            "src/features/settings/components/app-theme-toggle.tsx",
        ];

        for (const relativePath of legacyWebPaths) {
            expect(
                existsSync(join(process.cwd(), relativePath)),
                `${relativePath} should be deleted`,
            ).toBe(false);
        }
    });

    it("removes trimmed routes and helper modules from the repository", () => {
        const removedPaths = [
            "src/app/api/backup/route.ts",
            "src/app/api/export/route.ts",
            "src/app/api/recordings/[id]/enhance/route.ts",
            "src/app/api/recordings/[id]/export-obsidian/route.ts",
            "src/app/api/recordings/[id]/summary/route.ts",
            "src/app/api/recordings/upload/route.ts",
            "src/app/api/settings/ai/providers/route.ts",
            "src/app/api/settings/ai/providers/[id]/route.ts",
            "src/app/api/settings/obsidian/route.ts",
            "src/app/api/settings/obsidian/test/route.ts",
            "src/app/api/settings/storage/route.ts",
            "src/app/api/settings/test-email/route.ts",
            "src/app/api/settings/user/route.ts",
            "src/app/api/tags/route.ts",
            "src/app/api/tags/[id]/route.ts",
            "src/components/dashboard/tag-assignment.tsx",
            "src/components/settings-sections/export-section.tsx",
            "src/components/settings-sections/notifications-section.tsx",
            "src/components/settings-sections/obsidian-section.tsx",
            "src/components/settings-sections/providers-section.tsx",
            "src/components/settings-sections/storage-section.tsx",
            "src/components/settings-sections/summary-section.tsx",
            "src/components/settings-sections/tags-section.tsx",
            "src/lib/obsidian/client.ts",
            "src/lib/obsidian/formatter.ts",
            "src/lib/notifications/email.ts",
            "src/lib/transcription/browser-transcriber.ts",
        ];

        for (const relativePath of removedPaths) {
            expect(
                existsSync(join(process.cwd(), relativePath)),
                `${relativePath} should be deleted`,
            ).toBe(false);
        }
    });

    it("keeps neutral recording tag routes while removing legacy tag routes", () => {
        expect(
            existsSync(join(process.cwd(), "src/app/api/tags/route.ts")),
        ).toBe(false);
        expect(
            existsSync(join(process.cwd(), "src/app/api/tags/[id]/route.ts")),
        ).toBe(false);
        expect(
            existsSync(
                join(process.cwd(), "src/app/api/recording-tags/route.ts"),
            ),
        ).toBe(true);
        expect(
            existsSync(
                join(
                    process.cwd(),
                    "src/app/api/recordings/[id]/tags/route.ts",
                ),
            ),
        ).toBe(true);
    });

    it("removes empty legacy API shell directories from the repository", () => {
        const removedDirectories = [
            "src/app/api/backup",
            "src/app/api/export",
            "src/app/api/settings/ai",
            "src/app/api/settings/ai/providers",
            "src/app/api/settings/ai/providers/[id]",
            "src/app/api/settings/obsidian",
            "src/app/api/settings/obsidian/test",
            "src/app/api/settings/storage",
            "src/app/api/settings/test-email",
            "src/app/api/settings/user",
            "src/app/api/tags",
            "src/app/api/tags/[id]",
        ];

        for (const relativePath of removedDirectories) {
            expect(
                existsSync(join(process.cwd(), relativePath)),
                `${relativePath} should be deleted`,
            ).toBe(false);
        }
    });
});
