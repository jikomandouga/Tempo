/** Time-sortable unique id (timestamp prefix + random suffix). */
export function newId(): string {
  const time = Date.now().toString(36).padStart(9, '0');
  const rand = crypto.getRandomValues(new Uint32Array(2));
  return time + rand[0].toString(36).padStart(7, '0') + rand[1].toString(36).padStart(7, '0');
}
