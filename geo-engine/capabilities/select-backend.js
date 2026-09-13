const VALID = new Set(['auto', 'canvas2d', 'webgl1', 'webgl2', 'webgpu']);

export function backendCandidates(caps, preference = 'auto', implemented = { canvas2d: true, webgl1: true, webgl2: true, webgpu: false }) {
  if (!VALID.has(preference)) throw new RangeError(`Backend inconnu: ${preference}`);
  const available = (name) => implemented[name] && (name === 'canvas2d' ? caps.canvas2d : caps[name]);
  if (preference !== 'auto') return [preference, 'canvas2d'].filter((name, index, list) => available(name) && list.indexOf(name) === index);
  return ['webgpu', 'webgl2', 'webgl1', 'canvas2d'].filter(available);
}

export function selectBackend(caps, preference = 'auto', implemented) {
  return backendCandidates(caps, preference, implemented)[0] ?? 'canvas2d';
}