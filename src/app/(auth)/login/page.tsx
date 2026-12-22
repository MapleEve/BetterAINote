import { LoginForm } from "@/features/auth/components/login-form";
import { redirectIfAuthenticated } from "@/lib/auth-server";
import { isRegistrationOpen } from "@/lib/registration";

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
            linkInvalid={Boolean(error)}
            registrationOpen={registrationOpen}
        />
    );
}
