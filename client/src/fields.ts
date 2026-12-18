// Build-time macro: each action's request fields as form-input attributes,
// read from the schemas the server enforces. Bun inlines the result while
// bundling the client, so the page carries no zod and no copy of any limit.
// Must be imported `with { type: "macro" }`; it reads the server's
// actions module relative to the build's working directory (the repo root).

import { createRequire } from "node:module";
import { join } from "node:path";
import { describeRequest, type FieldProps } from "./field-props";

/** A request schema's fields: leaf fields are input attributes; a field
 *  whose value is itself a set of fields is a nested object or list item. */
export type FieldsShape = {
  [field: string]: FieldProps | FieldsShape;
};

export function actionFields<A>(): { [K in keyof A]: FieldsShape } {
  const actionsPath = join(process.cwd(), "server", "src", "actions.ts");
  const loaded = createRequire(join(process.cwd(), "package.json"))(
    actionsPath,
  ) as { Actions?: Record<string, { request: unknown }> };
  if (loaded.Actions === undefined) {
    throw new Error(
      `actionFields: ${actionsPath} does not export \`Actions\``,
    );
  }
  const fields: Record<string, unknown> = {};
  for (const [action, definition] of Object.entries(loaded.Actions)) {
    fields[action] = describeRequest(definition.request);
  }
  return fields as { [K in keyof A]: FieldsShape };
}
