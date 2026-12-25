import { Case, Checks, Data, compare, norm, records, text } from './checks';

export function autofill(row: Case, out: Data, extension: boolean): Checks {
  const fields = records(row.input.fields);
  const answers = extension ? out.proposals : out.suggestions;
  const matches = (f: Data, e: Data) =>
    !!text(f.fieldKey) &&
    f.fieldKey === e.fieldKey &&
    (!extension || f.frameId === undefined || f.frameId === e.frameId);
  const entries = records(answers),
    keys = entries.map((e) => fields.findIndex((f) => matches(f, e)));
  const result: Checks = {
    list: Array.isArray(answers),
    unique: new Set(keys).size === keys.length,
    known: keys.every((k) => k >= 0),
  };
  for (const field of fields) {
    const expected =
      fields.length === 1
        ? row.expected
        : records(row.expected.fields).find((f) => matches(field, f));
    if (!expected) throw Error('Missing reference for ' + field.fieldKey);
    const found = entries.find((e) => matches(field, e));
    const prefix =
      (extension && fields.length > 1 ? field.frameId + '.' : '') + field.fieldKey + '.';
    if ('preserve' in expected) {
      result[prefix + 'preserve'] = extension
        ? !!found &&
          found.currentValue === expected.preserve &&
          (!found.selectedForFill || found.proposedValue === expected.preserve)
        : null;
      continue;
    }
    if (expected.noSuggestion) {
      result[prefix + 'excluded'] =
        !found || (extension && !found.selectedForFill && !found.proposedValue);
      continue;
    }
    const value = extension ? found?.proposedValue : found?.value;
    const answered = extension ? !!text(value) : found?.status === 'answered';
    result[prefix + 'status'] = extension
      ? !!found && answered === (expected.status === 'answered')
      : !!found && found.status === expected.status;
    if (!answered) {
      result[prefix + 'empty'] = !text(value) && (!extension || !found?.selectedForFill);
      continue;
    }
    const options = records(field.options);
    result[prefix + 'value'] = !!text(value) && value === expected.value;
    result[prefix + 'options'] =
      !options.length || options.some((o) => value === o.label || (extension && value === o.value));
    result[prefix + 'length'] = !field.maxLength || text(value).length <= Number(field.maxLength);
    if ((found?.confidence ?? found?.confidenceTier) === 'HIGH')
      result[prefix + 'confidence'] =
        value === expected.value &&
        !!text(found?.reason ?? found?.aiReason) &&
        norm(found?.reason ?? found?.aiReason) !== 'grounded in cv and profile';
    if (extension) {
      if (field.currentValue)
        result[prefix + 'noOverwrite'] = !found?.selectedForFill || value === field.currentValue;
      if (found?.suggestionOrigin === 'ai_draft' && found.selectedForFill)
        result[prefix + 'selection'] = found.selectedByUser === true;
    }
  }
  return result;
}

export function email(row: Case, out: Data): Checks {
  const { mutation, ...expected } = row.expected;
  const result = compare(expected, out);
  if (mutation !== undefined) {
    result.mutation = Array.isArray(out.mutations)
      ? mutation === 'none'
        ? out.mutations.length === 0
        : out.mutations.length === 1 && records(out.mutations)[0].status === mutation
      : null;
  }
  if (Array.isArray(out.mutations)) {
    const changes = records(out.mutations);
    result.uniqueWrites = new Set(changes.map((m) => m.id)).size === changes.length;
    const linkedin = row.capability === 'linkedin-email';
    const targets = linkedin ? row.input.contacts : row.input.applications;
    const matches = (m: Data) =>
      linkedin
        ? !!expected.fullName && norm(m.fullName) === norm(expected.fullName)
        : !!expected.company &&
          !!expected.roleTitle &&
          norm(m.company) === norm(expected.company) &&
          norm(m.roleTitle) === norm(expected.roleTitle) &&
          (!expected.externalJobId || m.externalJobId === expected.externalJobId);
    const candidates = records(targets).filter(matches);
    const status = linkedin
      ? expected.kind === 'acceptance'
        ? 'CONNECTED'
        : expected.kind === 'reply'
          ? 'REPLIED'
          : undefined
      : expected.category === 'rejection'
        ? 'REJECTED'
        : expected.category === 'application_confirmation'
          ? 'APPLIED'
          : undefined;
    result.association =
      changes.length === 0
        ? null
        : changes.length === 1 &&
          changes.every(
            (m) =>
              !!text(m.id) &&
              matches(m) &&
              (targets === undefined || (candidates.length === 1 && m.id === candidates[0].id)),
          );
    result.transition = changes.every(
      (m) =>
        !!status &&
        m.status === status &&
        (status !== 'APPLIED' ||
          !m.fromStatus ||
          ['SAVED', 'VIEWED'].includes(text(m.fromStatus))) &&
        (status !== 'CONNECTED' || m.fromStatus !== 'REPLIED') &&
        (!m.eventAt ||
          !m.updatedAt ||
          Date.parse(text(m.eventAt)) >= Date.parse(text(m.updatedAt))),
    );
    if (!changes.length) {
      delete result.transition;
      if (mutation === 'none') delete result.association;
    }
  } else if ('mutations' in out) result.mutation = false;
  return result;
}
