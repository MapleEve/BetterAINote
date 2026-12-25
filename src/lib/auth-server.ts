import { headers } from "next/headers";
import { unauthorized } from "next/navigation";
import { auth } from "./auth";

/**
 * Get the current session on the server
 * Requires server component or API route
 */
export async function getSession() {
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    return session;
}

/**
 * Require authentication - returns 401 when no desktop or request session is active.
 * Use in server components.
 */
export async function requireAuth() {
    const session = await getSession();

    if (!session?.user) {
        unauthorized();
    }

    return session;
}
