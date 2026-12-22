import { createClient } from "@libsql/client";
import type { DesktopLocalUser } from "../src/lib/platform/desktop-session";

export const LOCAL_USER_ID = "local-desktop-user";
const LOCAL_USER_EMAIL = "desktop@local.betterainote.test";
const LOCAL_USER_NAME = "本地工作空间";

/**
 * The fixed primary key makes this idempotent: every launch gets the same user
 * and a second one can never be created.
 */
export async function ensureLocalUser(
    databaseUrl: string,
): Promise<DesktopLocalUser> {
    const client = createClient({ url: databaseUrl });
    try {
        await client.execute("PRAGMA busy_timeout = 5000");
        await client.execute({
            sql: "INSERT INTO users (id, email, email_verified, is_anonymous, name) VALUES (?, ?, 0, 1, ?) ON CONFLICT (id) DO NOTHING",
            args: [LOCAL_USER_ID, LOCAL_USER_EMAIL, LOCAL_USER_NAME],
        });
        const { rows } = await client.execute({
            sql: "SELECT id, email, name, created_at, updated_at FROM users WHERE id = ?",
            args: [LOCAL_USER_ID],
        });
        const [row] = rows;
        if (!row) {
            throw new Error("The local user could not be created");
        }
        return {
            id: String(row.id),
            email: String(row.email),
            name: String(row.name ?? LOCAL_USER_NAME),
            createdAt: new Date(Number(row.created_at)),
            updatedAt: new Date(Number(row.updated_at)),
        };
    } finally {
        client.close();
    }
}
