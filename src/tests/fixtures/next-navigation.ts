// There is no app router in the bundled test page; nothing here navigates.
const router = {
    back() {},
    forward() {},
    prefetch() {},
    push() {},
    refresh() {},
    replace() {},
};

export const useRouter = () => router;
export const usePathname = () => "/dashboard";
