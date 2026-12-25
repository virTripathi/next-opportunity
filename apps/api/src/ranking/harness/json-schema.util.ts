/**
 * Converts OpenAPI-style uppercase schemas (used across prompts/services) into
 * standard JSON Schema, plus provider-specific strict normalization.
 */
export function normalizeJsonSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const clone = JSON.parse(JSON.stringify(schema)) as Record<string, unknown>;
  const walk = (node: unknown): void => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    const obj = node as Record<string, unknown>;

    if (typeof obj.type === 'string') {
      const lower = obj.type.toLowerCase();
      if (obj.nullable === true) {
        obj.type = [lower, 'null'];
        delete obj.nullable;
      } else {
        obj.type = lower;
      }
    }

    if (obj.properties && typeof obj.properties === 'object' && !Array.isArray(obj.properties)) {
      for (const val of Object.values(obj.properties as Record<string, unknown>)) {
        walk(val);
      }
    }

    if (obj.items) {
      walk(obj.items);
    }

    for (const combinator of ['anyOf', 'oneOf', 'allOf'] as const) {
      const list = obj[combinator];
      if (Array.isArray(list)) {
        for (const item of list) walk(item);
      }
    }
  };
  walk(clone);
  return clone;
}

/**
 * Produces an OpenAI/Anthropic strict JSON Schema:
 * - lowercased types with explicit ["t", "null"] for nullable or optional fields
 * - additionalProperties: false on every object
 * - required lists every property key (required by OpenAI strict structured outputs)
 */
export function toStrictJsonSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const normalized = normalizeJsonSchema(schema);

  const makeStrict = (node: unknown, forceNullable: boolean): void => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    const obj = node as Record<string, unknown>;

    if (forceNullable) {
      if (typeof obj.type === 'string' && obj.type !== 'null') {
        obj.type = [obj.type, 'null'];
      } else if (Array.isArray(obj.type) && !obj.type.includes('null')) {
        obj.type = [...obj.type, 'null'];
      }
      if (Array.isArray(obj.enum) && !obj.enum.includes(null)) {
        obj.enum = [...obj.enum, null];
      }
    }

    const isObjectType =
      obj.type === 'object' || (Array.isArray(obj.type) && obj.type.includes('object'));

    if (
      isObjectType &&
      obj.properties &&
      typeof obj.properties === 'object' &&
      !Array.isArray(obj.properties)
    ) {
      const props = obj.properties as Record<string, unknown>;
      const existingRequired = new Set(
        Array.isArray(obj.required)
          ? obj.required.filter((k): k is string => typeof k === 'string')
          : [],
      );
      const keys = Object.keys(props);
      for (const key of keys) {
        makeStrict(props[key], !existingRequired.has(key));
      }
      obj.required = keys;
      obj.additionalProperties = false;
    }

    if (obj.items) {
      makeStrict(obj.items, false);
    }

    for (const combinator of ['anyOf', 'oneOf', 'allOf'] as const) {
      const list = obj[combinator];
      if (Array.isArray(list)) {
        for (const item of list) makeStrict(item, false);
      }
    }
  };

  makeStrict(normalized, false);
  return normalized;
}
