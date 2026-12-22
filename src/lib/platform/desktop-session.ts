export interface DesktopLocalUser {
    id: string;
    name: string;
    email: string;
    createdAt: Date;
    updatedAt: Date;
}

/**
 * The desktop client's server entry sets this in its own process, after its
 * access gate is in place. It is deliberately not an environment variable: no
 * configuration mistake can turn a web deployment into one without sign-in.
 */
const DESKTOP_LOCAL_USER = Symbol.for("betterainote.desktop.local-user");

type DesktopGlobal = typeof globalThis & {
    [DESKTOP_LOCAL_USER]?: DesktopLocalUser;
};

export function setDesktopLocalUser(user: DesktopLocalUser) {
    (globalThis as DesktopGlobal)[DESKTOP_LOCAL_USER] = user;
}

export function getDesktopSession() {
    const user = (globalThis as DesktopGlobal)[DESKTOP_LOCAL_USER];
    if (!user) {
        return null;
    }

    return {
        session: {
            id: "desktop",
            token: "",
            userId: user.id,
            // There is no session to expire: the user is whoever runs the app.
            expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
            createdAt: user.createdAt,
            updatedAt: user.updatedAt,
        },
        user: { ...user, emailVerified: false, isAnonymous: true },
    };
}
