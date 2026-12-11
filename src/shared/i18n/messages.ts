export type MessageParam = string | number | AppMessage

export interface MessageParams {
  'error.internal': { detail: string }
  'error.unexpected': Record<string, never>
  'error.unknown_method': { method: string }
  'error.connection_reset': Record<string, never>
  'target.not_found': { id: number }
  'target.owner_required': Record<string, never>
  'target.empty': Record<string, never>
  'target.bad_url': { value: string }
  'target.url_credentials': Record<string, never>
  'target.bad_host': { value: string }
  'target.scan_running': Record<string, never>
  'target.settings_locked': Record<string, never>
  'target.duplicate': Record<string, never>
  'scan.not_found': { id: number }
  'scan.call_not_found': { id: number }
  'scan.target_removed': { target: string }
  'scan.already_running': { target: string }
  'scan.cancelled_by_user': Record<string, never>
  'scan.intent_cancelled': Record<string, never>
  'scan.paused_by_user': Record<string, never>
  'scan.budget_used': Record<string, never>
  'scan.interrupted': Record<string, never>
  'scan.restart_loop': { times: number }
  'scan.nothing_finished': { reason: AppMessage }
  'scan.planner_failed': Record<string, never>
  'page.bad_cursor': Record<string, never>
  'scan.nothing_ran': Record<string, never>
  'scan.goal': { host: string }
  'scan.verify_intent': { title: string }
  'scan.stopped_detail': { detail: string }
  'scan.time_limit': Record<string, never>
  'scan.max_turns': { turns: number }
  'scan.no_finish': Record<string, never>
  'target.bad_number': { field: 'rate_per_min'; min: number; max: number }
  'target.bad_path': { path: string }
  'target.too_many_paths': { max: number }
  'target.note_too_long': { max: number }
  'finding.not_found': { id: number }
  'finding.bad_status': Record<string, never>
  'finding.bad_severity': Record<string, never>
  'finding.note_too_long': { max: number }
  'finding.bad_note': Record<string, never>
  'usage.bad_range': Record<string, never>
  'usage.bad_model': Record<string, never>
  'guard.bad_url': { url: string }
  'guard.protocol': { protocol: string }
  'guard.url_credentials': Record<string, never>
  'guard.host_denied': { host: string; target: string }
  'guard.origin_denied': { origin: string; target: string }
  'guard.port_denied': { port: number; target: string }
  'guard.method_disabled': { method: string }
  'guard.method_denied': { method: string }
  'guard.budget_used': { max: number }
  'guard.bad_port': { port: number }
  'guard.no_ports': Record<string, never>
  'guard.too_many_ports': { max: number }
  'guard.too_many_actions': { max: number }
  'guard.bad_action': Record<string, never>
  'guard.bad_selector': Record<string, never>
  'guard.value_too_long': Record<string, never>
  'tool.browser_unavailable': Record<string, never>
  'tool.bad_pattern': { max: number }
  'tool.bad_filter': { max: number }
  'tool.not_json': Record<string, never>
  'tool.jq_failed': { detail: string }
  'tool.jq_timeout': { seconds: number }
  'tool.data_too_long': { max: number }
  'tool.curl_raw_header': { header: string }
  'tool.fetch_failed': { detail: string }
  'tool.whois_no_domain': { host: string }
  'scan.bad_message': { max: number }
  'scan.message_not_running': Record<string, never>
  'scan.message_no_check': Record<string, never>
  'scan.message_no_planner': Record<string, never>
  'scan.too_many_messages': { max: number }
  'planner.too_many_checks': { max: number }
  'planner.probe_after_facts': Record<string, never>
  'planner.nothing_checked': Record<string, never>
  'scan.no_checks': Record<string, never>
  'planner.probe_limit': { max: number }
  'planner.checks_pending': { count: number }
  'planner.no_intents': Record<string, never>
  'planner.goal_met': Record<string, never>
  'planner.unknown_node': { id: number }
  'planner.unknown_asset': { id: number }
  'planner.check_not_running': { id: number }
  'scan.stopped_by_planner': Record<string, never>
  'scan.wrapping_up': Record<string, never>
  'scan.fact_empty': Record<string, never>
  'scan.finding_overlap': { findings: string }
  'graph.not_evidence': { id: number }
  'graph.not_fact': { id: number }
  'llm.unknown_provider': { provider: string }
  'llm.unknown_model': { provider: string; model: string }
  'llm.no_model': { provider: string }
  'llm.key_empty': Record<string, never>
  'llm.key_too_long': Record<string, never>
  'llm.cannot_encrypt': Record<string, never>
  'llm.no_key': { provider: string }
  'llm.key_unreadable': { provider: string }
  'llm.field_empty': { field: 'model' | 'base_url' | 'name' }
  'llm.field_too_long': { field: 'model' | 'base_url' | 'name' }
  'llm.bad_number': { field: 'temperature' | 'max_tokens' | 'context_window'; min: number; max: number }
  'llm.no_connection': Record<string, never>
  'llm.bad_roles': Record<string, never>
  'llm.connection_not_found': { id: number }
  'llm.models_failed': { detail: string }
  'llm.no_tool_call': Record<string, never>
  'llm.custom_incomplete': Record<string, never>
  'llm.bad_base_url': { value: string }
  'llm.base_url_protocol': Record<string, never>
  'llm.base_url_credentials': Record<string, never>
  'llm.check_failed': { detail: string }
  'secrets.unavailable': Record<string, never>
  'secrets.timeout': Record<string, never>
}

export type MessageCode = keyof MessageParams

export type AppMessage = { [C in MessageCode]: { code: C; params: MessageParams[C] } }[MessageCode]

export type MessageCatalog = {
  [C in MessageCode]: (params: MessageParams[C], render: (m: AppMessage) => string) => string
}

export function message<C extends MessageCode>(
  code: C,
  ...params: MessageParams[C] extends Record<string, never> ? [] : [MessageParams[C]]
): AppMessage {
  return { code, params: params[0] ?? {} } as AppMessage
}

export function renderMessage(catalog: MessageCatalog, m: AppMessage): string {
  const render = (inner: AppMessage): string => renderMessage(catalog, inner)
  const format = catalog[m.code] as ((p: unknown, r: typeof render) => string) | undefined
  if (!format) return m.code
  return format(m.params, render)
}

export function isAppMessage(value: unknown): value is AppMessage {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { code?: unknown }).code === 'string' &&
    typeof (value as { params?: unknown }).params === 'object'
  )
}
