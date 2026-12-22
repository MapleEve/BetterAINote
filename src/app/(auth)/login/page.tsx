import { LoginForm } from "@/features/auth/components/login-form";
import { redirectIfAuthenticated } from "@/lib/auth-server";
import { isRegistrationOpen } from "@/lib/registration";

/** The other reasons are not fixed by requesting a new link. */
const INVALID_LINK_ERRORS = new Set([
    "INVALID_TOKEN",
    "EXPIRED_TOKEN",
    "ATTEMPTS_EXCEEDED",
]);

export default async function LoginPage({
    searchParams,
}: {
    searchParams: Promise<{ error?: string | string[] }>;
}) {
    await redirectIfAuthenticated();
    const [registrationOpen, { error }] = await Promise.all([
        isRegistrationOpen(),
        searchParams,
    ]);

    return (
        <LoginForm
            returnError={
                error
                    ? INVALID_LINK_ERRORS.has(String(error))
                        ? "link-invalid"
                        : "failed"
                    : undefined
            }
            registrationOpen={registrationOpen}
        />
    );
}
