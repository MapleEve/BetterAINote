"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { WindowDragBar } from "@/components/business/window-titlebar";

export default function AppLayout({ children }: { children: ReactNode }) {
    const pathname = usePathname();

    // The workbench brings its own title bar.
    if (pathname === "/dashboard") {
        return children;
    }

    return (
        <>
            <WindowDragBar />
            {children}
        </>
    );
}
