import type { FindingState, NodeKind, RetestOutcome, ScanStatus, Severity, TargetKind } from '@shared/api'

export const en = {
  nav: {
    features: 'Features',
    system: 'System',
    dashboard: 'Dashboard',
    targets: 'Targets',
    scans: 'Scans',
    findings: 'Findings',
    model: 'Model',
    server: 'Server',
    settings: 'Settings'
  },
  severity: {
    critical: 'Critical',
    high: 'High',
    medium: 'Medium',
    low: 'Low',
    info: 'Info'
  } satisfies Record<Severity, string>,
  scanStatus: {
    queued: 'Queued',
    running: 'Running',
    done: 'Done',
    failed: 'Failed',
    cancelled: 'Cancelled'
  } satisfies Record<ScanStatus, string>,
  nodeKind: {
    goal: 'Goal',
    intent: 'Intent',
    fact: 'Fact',
    finding: 'Finding'
  } satisfies Record<NodeKind, string>,
  targetKind: {
    url: 'URL',
    host: 'Host'
  } satisfies Record<TargetKind, string>,
  common: {
    actions: 'Actions',
    allStatuses: 'All statuses',
    all: 'All',
    viewAll: 'View all',
    refresh: 'Refresh',
    save: 'Save',
    count: (shown: number, total: number) => `${shown} / ${total}`
  },
  dashboard: {
    description: 'Targets, scans and findings at a glance',
    targets: 'Targets',
    targetsHint: 'Registered and owner confirmed',
    activeScans: 'Active scans',
    scansTotal: (n: number) => `${n} scans in total`,
    openFindings: 'Open findings',
    severeHint: (n: number) => `${n} critical or high`,
    fixed: 'Fixed on retest',
    fixedHint: 'Confirmed gone by a retest',
    recentScans: 'Recent scans',
    recentFindings: 'Recent findings',
    noScans: 'No scans yet.',
    noFindings: 'No findings yet.'
  },
  targets: {
    description: 'Hosts you own or are authorized to test',
    search: 'Search targets',
    target: 'Target',
    kind: 'Kind',
    limits: 'Limits',
    added: 'Added',
    lastTest: 'Last test',
    limitValue: (rate: number, max: number) => `${rate}/min, ${max} per scan`,
    empty: 'No targets yet. Add one to start scanning.',
    noMatch: 'No targets match.',
    test: 'Test',
    testLabel: (v: string) => `Test ${v}`,
    scan: 'Scan',
    scanLabel: (v: string) => `Start scan for ${v}`,
    removeLabel: (v: string) => `Remove ${v}`,
    testing: 'testing',
    testResult: (status: number, ms: number, url: string) => `HTTP ${status} in ${ms} ms from ${url}`,
    blockedRedirect: (to: string) => `, blocked redirect to ${to}`,
    addTarget: 'Add target',
    addDescription: 'Only add hosts you own or have written permission to test.',
    targetKind: 'Target kind',
    owner: 'I own this host or am authorized to test it',
    add: 'Add'
  },
  scans: {
    description: 'Every scan run against your targets',
    scanTarget: 'Scan target',
    start: 'Start scan',
    status: 'Scan status',
    id: 'ID',
    target: 'Target',
    statusColumn: 'Status',
    created: 'Created',
    finished: 'Finished',
    retestOf: (id: number) => `retest of #${id}`,
    empty: 'No scans yet. Start one from a target.',
    noMatch: 'No scans match.',
    cancel: 'Cancel',
    open: 'Open',
    openLabel: (id: number) => `Open scan ${id}`,
    allScans: 'All scans',
    title: (id: number) => `Scan #${id}`,
    createdAt: (time: string) => `Created ${time}`,
    loading: 'Loading',
    cancelScan: 'Cancel scan',
    report: 'Download report',
    intents: 'Intents',
    facts: 'Facts',
    findings: 'Findings',
    graph: 'Node graph',
    kind: 'Kind',
    nodeTitle: 'Title',
    state: 'State',
    noNodes: 'No nodes yet.'
  },
  findings: {
    description: 'Vulnerabilities found across every scan',
    open: 'Open findings',
    search: 'Search findings',
    status: 'Finding status',
    severity: 'Severity',
    finding: 'Finding',
    target: 'Target',
    statusColumn: 'Status',
    found: 'Found',
    empty: 'No findings yet.',
    noMatch: 'No findings match.',
    detailsLabel: (title: string) => `Details of ${title}`,
    retest: 'Retest',
    retestLabel: (title: string) => `Retest ${title}`,
    dismiss: 'Dismiss',
    restore: 'Restore',
    actionLabel: (action: string, title: string) => `${action} ${title}`,
    openState: 'Open',
    state: { confirmed: 'Confirmed', dismissed: 'Dismissed' } satisfies Record<FindingState, string>,
    retestOutcome: {
      running: 'Retesting',
      'still-present': 'Still present',
      fixed: 'Fixed',
      inconclusive: 'Inconclusive'
    } satisfies Record<RetestOutcome, string>
  },
  model: {
    description: 'The LLM that plans and runs every scan',
    providerAndModel: 'Provider and model',
    provider: 'Provider',
    model: 'Model',
    using: (provider: string, model: string) => `Using ${provider} ${model}`,
    apiKey: 'API key',
    keyPlaceholder: (provider: string) => `API key for ${provider}`,
    saveKey: 'Save key',
    removeKey: 'Remove key',
    keyStored: (provider: string) => `API key for ${provider} is saved encrypted on this computer.`,
    keyEnv: (provider: string) => `API key for ${provider} comes from its environment variable.`,
    keyMissing: (provider: string) => `No API key for ${provider}. Enter it above.`,
    keyUnavailable: "This computer cannot encrypt a key. Set the provider's environment variable instead.",
    keyBasic: 'No OS keyring was found, so a saved key is only obfuscated on this computer.'
  },
  server: {
    description: 'The background process that runs scans and keeps the database',
    status: 'Status',
    connecting: 'connecting...',
    rows: { pid: 'PID', platform: 'Platform', node: 'Node', uptime: 'Uptime', memory: 'Memory' },
    heartbeat: (time: string) => `heartbeat: ${time}`,
    echo: 'Echo',
    message: 'message',
    send: 'Send'
  },
  settings: {
    description: 'Preferences for this app',
    language: 'Language',
    languageHint: 'Messages from the background server stay in English.'
  }
}

export type Messages = typeof en
