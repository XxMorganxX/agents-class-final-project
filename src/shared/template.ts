/**
 * Fills `{{name}}` placeholders in a prompt template from config. The templates themselves live
 * only in `src/shared/config.ts`; this is just the substitution.
 */
const PLACEHOLDER = /\{\{([A-Za-z][A-Za-z0-9]*)\}\}/g;

export function fillTemplate(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(PLACEHOLDER, (_match, name: string) => {
    // Own properties only: `{{constructor}}` must never pick up Object.prototype.constructor.
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    if (value === undefined) {
      // A missing value is a programmer error: the caller and the template disagree.
      throw new Error(`Prompt template placeholder {{${name}}} has no value`);
    }
    return value;
  });
}

export function templatePlaceholders(template: string): string[] {
  const seen: string[] = [];
  for (const match of template.matchAll(PLACEHOLDER)) {
    const name = match[1];
    if (name !== undefined && !seen.includes(name)) seen.push(name);
  }
  return seen;
}
