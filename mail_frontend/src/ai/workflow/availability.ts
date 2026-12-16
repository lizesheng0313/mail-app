import { findActionTool } from './configuration'

export function onlineBrowserSteps(steps: any[], depth = 0): any[] {
  if (!Array.isArray(steps) || depth > 6) return []
  return steps.flatMap(step => {
    if (!step || typeof step !== 'object') return []
    if (['web_crawler', 'web_crawler_plugin'].includes(step.plugin_id) || step.plugin_id?.startsWith('browser:')) return [step]
    if (!step.plugin_id?.startsWith('builtin:')) return []
    const p = step.parameters || {}
    return [p.workflow, ...(Array.isArray(p.workflows) ? p.workflows : [])]
      .flatMap(child => onlineBrowserSteps(child?.steps, depth + 1))
  })
}

export function asLocalBrowser(step: any, tools: any[]) {
  const catalog = tools.filter(item => item.plugin_id === 'local_browser')
    .map(item => ({ ...item, plugin_id: 'web_crawler' }))
  const tool = findActionTool(step.action === 'switch_to_frame' ? { ...step, action: 'enter_frame' } : step, catalog)
  if (!tool) return null
  const parameters = { ...step.parameters }
  if (tool.action === 'input_text' && 'value' in parameters) {
    parameters.text ??= parameters.value
    delete parameters.value
  }
  if (Object.keys(parameters).some(key => !(key in (tool.inputSchema?.properties || {})))) return null
  return { ...step, plugin_id: 'local_browser', action: tool.action, parameters, config: {} }
}

export function desktopOnly(tool: any) {
  return ['local_browser', 'mail:bind_auxiliary'].includes(tool?.plugin_id) || tool?.desktop_only === true || tool?._meta?.desktop_only === true ||
    tool?._meta?.path === '/open/v1/files/save-local' ||
    /^platform_save_local_files_post_/.test(tool?.action || '')
}

export function containsDesktopTool(steps: any[], tools: any[], depth = 0, browserOnly = false): boolean {
  if (!Array.isArray(steps) || depth > 6) return false
  return steps.some(step => {
    if (!step || typeof step !== 'object') return false
    if (browserOnly ? ['local_browser', 'mail:bind_auxiliary'].includes(step.plugin_id) : desktopOnly(findActionTool(step, tools) || step)) return true
    const parameters = step.parameters || {}
    const embedded = [
      parameters.workflow,
      ...(Array.isArray(parameters.workflows) ? parameters.workflows : [])
    ]
    return embedded.some(workflow => containsDesktopTool(workflow?.steps, tools, depth + 1, browserOnly)) ||
      (parameters.action && containsDesktopTool([parameters.action], tools, depth + 1, browserOnly))
  })
}
