export function getDocView(doc: Document | null | undefined): Window & typeof globalThis {
  return (doc?.defaultView || globalThis) as unknown as Window & typeof globalThis;
}

export function getElementView(el: Element): Window & typeof globalThis {
  return getDocView(el.ownerDocument);
}

export function escapeCssIdentifier(value: string, doc?: Document | null): string {
  const view = getDocView(doc);
  if (typeof view.CSS?.escape === 'function') {
    return view.CSS.escape(value);
  }
  return value.replace(/([!"#$%&'()*+,./:;<=>?@[\\\]^`{|}~])/g, '\\$1');
}

export function isElementNode(node: unknown): node is HTMLElement {
  return Boolean(node && typeof node === 'object' && (node as Node).nodeType === 1);
}

export function isDocumentNode(node: unknown): node is Document {
  return Boolean(node && typeof node === 'object' && (node as Node).nodeType === 9);
}
