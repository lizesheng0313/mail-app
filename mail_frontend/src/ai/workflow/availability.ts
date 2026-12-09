import { findActionTool } from './configuration'

export function desktopOnly(tool: any) {
  return tool?.desktop_only === true || tool?._meta?.desktop_only === true ||
    tool?._meta?.path === '/open/v1/files/save-local' ||
    /^platform_save_local_files_post_/.test(tool?.action || '')
}

export function containsDesktopTool(steps: any[], tools: any[], depth = 0): boolean {
  if (!Array.isArray(steps) || depth > 6) return false
  return steps.some(step => {
    if (!step || typeof step !== 'object') return false
    if (desktopOnly(findActionTool(step, tools) || step)) return true
    const parameters = step.parameters || {}
    const embedded = [
      parameters.workflow,
      ...(Array.isArray(parameters.workflows) ? parameters.workflows : [])
    ]
    return embedded.some(workflow => containsDesktopTool(workflow?.steps, tools, depth + 1)) ||
      (parameters.action && containsDesktopTool([parameters.action], tools, depth + 1))
  })
}
