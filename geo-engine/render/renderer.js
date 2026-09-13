export function isRenderer(value) {
  return value !== null
    && typeof value === 'object'
    && ['initialize', 'resize', 'render', 'destroy'].every((method) => typeof value[method] === 'function');
}