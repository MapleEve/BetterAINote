import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import {
    getSearchIndexingProgress,
    runSearchReadWithBusyRetry,
    SEARCH_ENTITY_TYPES,
    type SearchEntityType,
    searchLibrary,
} from "@/server/modules/search";
import { hasLiveSyncWorker } from "@/server/modules/sync/worker-state";

class SearchValidationError extends Error {}
const SEARCH_PUBLIC_FAILURE_MESSAGE = "Failed to search library";

function searchErrorResponse(error: unknown) {
    if (error instanceof SearchValidationError) {
        return {
            body: { error: error.message },
            status: 400,
        };
    }

    return {
        body: { error: SEARCH_PUBLIC_FAILURE_MESSAGE },
        status: 500,
    };
}

function noStoreJson(body: unknown, init?: ResponseInit) {
    return NextResponse.json(body, {
        ...init,
        headers: {
            "Cache-Control": "private, no-store",
            ...(init?.headers ?? {}),
        },
    });
}

function parseLimit(value: string | null) {
    const parsed = Number.parseInt(value ?? "50", 10);
    if (!Number.isFinite(parsed)) {
        return 50;
    }
    return Math.min(Math.max(parsed, 1), 100);
}

function parseEntityTypes(url: URL): SearchEntityType[] | undefined {
    const values = url.searchParams
        .getAll("type")
        .flatMap((value) => value.split(","))
        .map((value) => value.trim())
        .filter(Boolean);

    if (values.length === 0) {
        return undefined;
    }

    const allowed = new Set<string>(SEARCH_ENTITY_TYPES);
    for (const value of values) {
        if (!allowed.has(value)) {
            throw new SearchValidationError(
                `Unsupported search entity type: ${value}`,
            );
        }
    }

    return [...new Set(values)] as SearchEntityType[];
}

export async function GET(request: Request) {
    try {
        const session = await auth.api.getSession({
            headers: request.headers,
        });

        if (!session?.user) {
            return noStoreJson({ error: "Unauthorized" }, { status: 401 });
        }

        const url = new URL(request.url);
        const query = url.searchParams.get("q") ?? "";
        const entityTypes = parseEntityTypes(url);
        // The worker briefly locks the database while it writes the index.
        const body = await runSearchReadWithBusyRetry(async () => {
            const indexing = await getSearchIndexingProgress({
                userId: session.user.id,
            });

            // Without a live worker the queue never drains: use the index as
            // it is.
            if (indexing.active && (await hasLiveSyncWorker())) {
                return { results: [], indexing };
            }

            const results = await searchLibrary({
                userId: session.user.id,
                query,
                entityTypes,
                limit: parseLimit(url.searchParams.get("limit")),
            });

            return { results };
        });

        return noStoreJson(body);
    } catch (error) {
        console.error("Error searching library:", error);
        const response = searchErrorResponse(error);
        return noStoreJson(response.body, { status: response.status });
    }
}
