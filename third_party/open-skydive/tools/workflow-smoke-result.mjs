// The raw Electron preload returns errors as { error }, rather than rejecting.
// Keep those diagnostics before the smoke test dereferences the result.
const hasId = result => typeof result?.id === 'string' && result.id.trim() !== ''

export function checkedWorkflowResult(op, result) {
  if (result && typeof result === 'object' && Object.hasOwn(result, 'error')) {
    throw Error(op + ': ' + (typeof result.error === 'string' ? result.error : 'invalid IPC error response'))
  }
  let problem
  switch (op) {
    case 'workflowLastDraft':
      if (!Array.isArray(result?.workflow?.params)) problem = 'expected a workflow draft with parameters'
      break
    case 'workflowSave':
      if (!hasId(result)) problem = 'expected a saved workflow id'
      break
    case 'workflowList':
      if (!Array.isArray(result)) problem = 'expected a workflow array'
      else if (!hasId(result[0])) problem = 'expected a saved workflow in the list'
      break
    case 'workflowExport':
      if (typeof result !== 'string' || !result.trim()) problem = 'expected a serialized workflow'
      break
    case 'workflowDelete':
      if (typeof result?.removed !== 'boolean') problem = 'expected a removal result'
      break
    default:
      problem = 'unsupported workflow smoke operation'
  }
  if (problem) throw Error(op + ': ' + problem)
  return result
}
