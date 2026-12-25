import type { NextConfig } from "next";

const nextConfig: NextConfig = {
    output: "standalone",
    experimental: {
        authInterrupts: true,
    },
    // Pages named page.dev.tsx, such as the component preview, only exist while
    // developing. A production build does not know the extension.
    pageExtensions:
        process.env.NODE_ENV === "development"
            ? ["dev.tsx", "tsx", "ts"]
            : ["tsx", "ts"],
    outputFileTracingExcludes: {
        "*": [".git/**/*"],
    },
    allowedDevOrigins: ["127.0.0.1"],
    turbopack: {
        root: process.cwd(),
    },
    images: {
        loader: "custom",
        loaderFile: "./loader.ts",
        remotePatterns: [],
    },
};

export default nextConfig;
