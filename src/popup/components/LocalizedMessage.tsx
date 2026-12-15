import { Fragment, type ReactNode } from "react";
import { parseMessageSlots, type MessageKey } from "../../lib/i18n";

export function renderLocalizedSlots(key: MessageKey, slots: ReactNode[]): ReactNode {
  return parseMessageSlots(key, slots.length).map((part, idx) =>
    part.type === "text" ? (
      <Fragment key={idx}>{part.text}</Fragment>
    ) : (
      <Fragment key={idx}>{slots[part.index]}</Fragment>
    ),
  );
}
