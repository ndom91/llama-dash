import type { ApiModel } from '../../lib/schemas/model'
import { type EndpointType, endpointTypeInfo } from '../connect/endpointTypes'

function reportsNoCapabilities(model: ApiModel): boolean {
  const { inputModalities, outputModalities, flags } = model.capabilities
  return inputModalities.length === 0 && outputModalities.length === 0 && flags.length === 0
}

/**
 * Models a playground tab offers: those whose capabilities support its type.
 * Capability metadata is optional in llama-swap, so chat also keeps models that
 * report nothing (peers, selectors), and every tab falls back to all models when
 * none match. The selected model always stays listed so the select never blanks.
 */
export function playgroundModels<T extends ApiModel>(models: ReadonlyArray<T>, type: EndpointType, selected: string) {
  const { matches } = endpointTypeInfo(type)
  const offered = (model: T) => matches(model) || (type === 'text' && reportsNoCapabilities(model))
  if (!models.some(offered)) return [...models]
  return models.filter((model) => offered(model) || model.id === selected)
}
