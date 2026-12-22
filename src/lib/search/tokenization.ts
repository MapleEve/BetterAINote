const FTS_OPERATOR_WORDS = new Set(["and", "or", "not", "near"]);
// The long vowel mark and the half-width voicing marks belong to no single
// script, but they are part of Japanese words.
const CJK_RUN =
    "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}\\u30FC\\uFF70\\uFF9E\\uFF9F]+";
const TOKEN_PATTERN = new RegExp(`${CJK_RUN}|[A-Za-z0-9_]+`, "gu");
const CJK_TOKEN_PATTERN = new RegExp(`^${CJK_RUN}$`, "u");

function isCjkToken(token: string) {
    return CJK_TOKEN_PATTERN.test(token);
}

function cjkBigrams(token: string) {
    const chars = Array.from(token);
    if (chars.length <= 1) {
        return [];
    }

    const terms: string[] = [];
    for (let index = 0; index < chars.length - 1; index += 1) {
        terms.push(chars.slice(index, index + 2).join(""));
    }
    return terms;
}

function uniqueTerms(terms: string[]) {
    return [...new Set(terms.filter(Boolean))];
}

function searchTokens(input: string) {
    return Array.from(input.matchAll(TOKEN_PATTERN), ([token]) =>
        isCjkToken(token) ? token : token.toLocaleLowerCase(),
    ).filter((token) => !FTS_OPERATOR_WORDS.has(token));
}

export function buildSearchTerms(input: string) {
    return uniqueTerms(
        searchTokens(input).flatMap((token) =>
            isCjkToken(token) ? [token, ...cjkBigrams(token)] : [token],
        ),
    );
}

/**
 * The index holds a CJK run as one whole token plus its bigrams, so a longer
 * phrase inside a run only matches through its bigrams. A single CJK character
 * is a token only when it stands alone in the text; next to other terms it is
 * left to `buildCjkPhrases`.
 */
export function buildFtsMatchQuery(input: string) {
    const terms = searchTokens(input).flatMap((token) => {
        const bigrams = isCjkToken(token) ? cjkBigrams(token) : [];
        return bigrams.length > 0 ? bigrams : [token];
    });
    const indexedTerms = terms.filter(
        (term) => !isCjkToken(term) || Array.from(term).length > 1,
    );

    return uniqueTerms(indexedTerms.length > 0 ? indexedTerms : terms).join(
        " ",
    );
}

/** CJK runs of the query; a result has to contain each of them unbroken. */
export function buildCjkPhrases(input: string) {
    return uniqueTerms(searchTokens(input).filter(isCjkToken));
}

export function buildFtsIndexText(input: string | null | undefined) {
    const value = input?.trim() ?? "";
    if (!value) {
        return "";
    }

    const fallbackTerms = buildSearchTerms(value);

    return uniqueTerms([value, ...fallbackTerms]).join(" ");
}
