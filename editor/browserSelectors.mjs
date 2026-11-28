// Return expressions evaluated inside the browser by browserHarness. Each lookup
// has one intended target; duplicate names require a narrower scope.
function findNamedControl(root, kind, name) {
  if (!root) return null;
  const normalize = value => (value || '').replace(/\s+/g, ' ').trim();
  const labelText = label => {
    const copy = (label.querySelector('.field-label') || label).cloneNode(true);
    copy.querySelectorAll('.required-marker, input, textarea, select, button, [aria-hidden="true"]').forEach(node => node.remove());
    return normalize(copy.textContent);
  };
  const accessibleName = node => {
    if (node.hasAttribute('aria-label')) return normalize(node.getAttribute('aria-label'));
    if (node.hasAttribute('aria-labelledby')) return normalize(node.getAttribute('aria-labelledby').split(/\s+/).map(id => node.ownerDocument.getElementById(id)?.textContent || '').join(' '));
    if (kind !== 'field') return normalize(node.textContent);
    const labels = [...node.ownerDocument.querySelectorAll('label')].filter(label => label.contains(node) || node.id && label.getAttribute('for') === node.id);
    return normalize(labels.map(labelText).join(' '));
  };
  const selector = { button: 'button, [role="button"]', link: 'a[href]', field: 'input, textarea, select' }[kind];
  const matches = [...root.querySelectorAll(selector)].filter(node => accessibleName(node) === normalize(name));
  if (matches.length > 1) throw new Error(`Multiple ${kind} controls named "${name}"; narrow the selector scope.`);
  return matches[0] || null;
}
const named = (kind, name, scope) => `(${findNamedControl.toString()})(${scope}, ${JSON.stringify(kind)}, ${JSON.stringify(name)})`;
export const namedButton = (name, scope = 'document') => named('button', name, scope);
export const namedLink = (name, scope = 'document') => named('link', name, scope);
export const namedField = (name, scope = 'document') => named('field', name, scope);
