import { Kbd } from "@/components/ui/kbd";
import styles from "./shortcut-list.module.css";

export function ShortcutList({
    items,
}: {
    items: ReadonlyArray<{ keys: string; label: string }>;
}) {
    return (
        <ul className={styles.list} data-slot="shortcut-list">
            {items.map((item) => (
                <li className={styles.item} key={item.keys}>
                    <Kbd size="md">{item.keys}</Kbd>
                    {item.label}
                </li>
            ))}
        </ul>
    );
}
