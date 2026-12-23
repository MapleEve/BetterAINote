import styles from "./search-result-row.module.css";

/** Marks the first match of the query inside a text. */
export function SearchHighlight({
    query,
    text,
}: {
    query: string;
    text: string;
}) {
    const needle = query.trim();
    const index = needle
        ? text.toLocaleLowerCase().indexOf(needle.toLocaleLowerCase())
        : -1;
    if (index < 0) return text;
    const end = index + needle.length;
    return (
        <>
            {text.slice(0, index)}
            <mark className={styles.mark}>{text.slice(index, end)}</mark>
            {text.slice(end)}
        </>
    );
}
