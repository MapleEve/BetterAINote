export type Translator = (
    key: string,
    replacements?: Record<string, string | number>,
) => string;
