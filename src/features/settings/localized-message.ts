/** What `normalizeServiceUrl` rejects, behind the name of the field. */
const SERVICE_URL_PROBLEMS: [pattern: RegExp, en: string, zh: string][] = [
    [
        / must be a valid absolute URL$/,
        "Enter the full address, starting with http:// or https://",
        "请填写完整地址，以 http:// 或 https:// 开头",
    ],
    [
        / must use http or https$/,
        "The address must start with http:// or https://",
        "地址需要以 http:// 或 https:// 开头",
    ],
    [
        / must include a hostname$/,
        "The address has no host name",
        "地址缺少主机名",
    ],
    [
        / must not include embedded credentials$/,
        "The address must not contain a user name or password",
        "地址不能带用户名或密码",
    ],
    [
        / must not include query parameters or fragments$/,
        "The address must not contain query parameters or #",
        "地址不能带查询参数或 #",
    ],
];

/** Says what is wrong with a service address, or null for other messages. */
export function localizeServiceUrlProblem(message: string, isZh: boolean) {
    const problem = SERVICE_URL_PROBLEMS.find(([pattern]) =>
        pattern.test(message),
    );
    if (!problem) return null;
    return isZh ? problem[2] : problem[1];
}

const HAN = /\p{Script=Han}/u;

/**
 * Some routes answer with an English sentence. The Chinese interface shows its
 * own wording for those instead.
 */
export function readableMessage(
    message: string | null | undefined,
    fallback: { en: string; zh: string },
    isZh: boolean,
) {
    const text = message?.trim();
    const urlProblem = text && localizeServiceUrlProblem(text, isZh);
    if (urlProblem) return urlProblem;
    if (text && (!isZh || HAN.test(text))) return text;
    return isZh ? fallback.zh : fallback.en;
}
