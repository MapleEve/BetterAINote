type SourceProviderMark = {
    cover: boolean;
    icon: string | null;
    /** A black drawing that needs light ink on dark surfaces. */
    ink?: boolean;
    key: string;
    label: string;
    letter: string;
};

/** Fixed marks of the providers, in the order the sidebar lists them. */
export const SOURCE_PROVIDER_MARKS = [
    {
        key: "dingtalk-a1",
        label: "钉钉",
        icon: "/assets/sources/dingtalk.svg",
        cover: false,
        letter: "钉",
    },
    {
        key: "ticnote",
        label: "TicNote",
        icon: "/assets/sources/ticnote.png",
        cover: false,
        letter: "T",
    },
    {
        key: "plaud",
        label: "Plaud",
        icon: "/assets/sources/plaud.png",
        cover: true,
        ink: true,
        letter: "P",
    },
    {
        key: "feishu-minutes",
        label: "飞书妙记",
        icon: "/assets/sources/feishu.jpeg",
        cover: true,
        letter: "飞",
    },
    {
        key: "iflyrec",
        label: "讯飞听见",
        icon: null,
        cover: false,
        letter: "讯",
    },
] as const satisfies readonly SourceProviderMark[];

export type SourceProviderKey = (typeof SOURCE_PROVIDER_MARKS)[number]["key"];

export function findSourceProviderMark(
    provider: string | null | undefined,
): SourceProviderMark | null {
    return SOURCE_PROVIDER_MARKS.find((item) => item.key === provider) ?? null;
}
