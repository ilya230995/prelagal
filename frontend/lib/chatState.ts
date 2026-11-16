// Which document the chat is drafting, and its values, as a pure function of stream events.

import type { ChatEvent } from "./chat";
import type { Registry } from "./documents/registry";

export type DocState = { id: string; values: unknown } | null;

export function applyEvent(doc: DocState, event: ChatEvent, registry: Registry): DocState {
  if (event.type === "document") {
    const docModule = registry.get(event.id);
    // The server only switches to manifest documents; ignore anything else rather than break.
    return docModule ? { id: event.id, values: docModule.initialValues(event.values) } : doc;
  }
  if (event.type === "fields" && doc) {
    const docModule = registry.get(doc.id);
    return docModule ? { ...doc, values: docModule.applyUpdates(doc.values, event.updates) } : doc;
  }
  return doc;
}
