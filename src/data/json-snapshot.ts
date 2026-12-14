// Fronteira JSON do snapshot: o contrato do Orca (`PLUGIN_JSON_VALUE = z.json()`)
// rejeita propriedades `undefined` e valores não finitos. Todo snapshot que sai do
// worker (cache, respostas `snapshot:*` e `panels.post('snapshot', ...)`) passa aqui.
export function toJsonSnapshot<T>(value: T): T {
  if (value === undefined) return value
  return JSON.parse(JSON.stringify(value)) as T
}
