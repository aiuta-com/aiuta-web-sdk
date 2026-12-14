import type { AiutaTryOnType } from '@lib/config'
import type { SizeFitRequestOptions, TryOnRequestOptions } from '@lib/rpc'

/**
 * The trailing options of the tryOn RPC: present when any field is set, so a
 * call carrying only the try-on type (how an outfit is started) still sends
 * it; undefined otherwise. Without a try-on type the object has exactly the
 * shape it had before the type existed.
 */
export const tryOnRequestOptions = (fields: {
  gender?: string
  sizeFit?: SizeFitRequestOptions
  tryOnType?: AiutaTryOnType
}): TryOnRequestOptions | undefined => {
  const { gender, sizeFit, tryOnType } = fields
  if (!gender && !sizeFit && !tryOnType) return undefined
  return { gender, sizeFit, ...(tryOnType ? { tryOnType } : {}) }
}
