export const plans = {
  system: ['random', 'custom', 'createGroup', 'manage', 'batch', 'refresh'],
  hosted: ['domains', 'random', 'custom', 'createGroup', 'manage', 'batch', 'refresh'],
  domains: ['domainAdd', 'domainGrants', 'domainVerify', 'domainEarnings', 'domainInbox'],
  external: ['add', 'more', 'createGroup', 'manage', 'batch', 'refresh', 'compose', 'tools'],
  'share-links': ['shareSearch', 'shareActions', 'shareSelect']
} as const

export type GuidePage = keyof typeof plans
export type Step = typeof plans[GuidePage][number]

export const titles: Record<Step, string> = {
  random: 'home.freeClaimMailbox', custom: 'home.customGenerate', add: 'home.addMailbox',
  domains: 'userLayout.myDomains', more: 'externalMailbox.moreActions', batch: 'mail.batchAction',
  refresh: 'home.refreshNow', createGroup: 'mailGroups.create', manage: 'mailGroups.title',
  compose: 'userLayout.bulkSend', tools: 'workspace.mailboxTools',
  domainAdd: 'domainsPage.addDomain', domainGrants: 'autoDns.grants', domainVerify: 'autoDns.verify',
  domainEarnings: 'domainsPage.earningsPromptLabel', domainInbox: 'home.hostedMailbox',
  shareSearch: 'shareMailbox.managedTitle', shareActions: 'shareMailbox.viewBatchLinks',
  shareSelect: 'shareMailbox.batchDelete'
}

const preferredTargets: Partial<Record<Step, string>> = { shareActions: 'shareRow', domainVerify: 'domainDetail' }

export function targetFor(step: Step) {
  const preferred = preferredTargets[step]
  const names = preferred ? [preferred, step] : [step]
  for (const name of names) {
    for (const el of document.querySelectorAll<HTMLElement>(`[data-guide="${name}"]`)) {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight &&
          r.left < window.innerWidth && r.right > 0 && getComputedStyle(el).visibility !== 'hidden') return el
    }
  }
}
