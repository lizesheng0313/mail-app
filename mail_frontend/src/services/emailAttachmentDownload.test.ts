import { beforeEach, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ desktop: vi.fn(), android: vi.fn(), message: vi.fn(), save: vi.fn(), invoke: vi.fn(), accounts: vi.fn(), oauth: vi.fn() }))
vi.mock('@/services/api', () => ({ isTauri: mocks.desktop }))
vi.mock('@/services/clientPlatform', () => ({ isAndroidApp: mocks.android }))
vi.mock('@/utils/message', () => ({ showMessage: mocks.message }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: mocks.save }))
vi.mock('@/api/batchLogin', () => ({ batchLoginAPI: { getAllAccounts: mocks.accounts } }))
vi.mock('@/services/desktopOAuthMailbox', () => ({ runDesktopOAuthMailboxAction: mocks.oauth }))
import { downloadEmailAttachment } from './emailAttachmentDownload'
const email = { id: 1, mailbox_id: 7, mailbox_type: 'external', message_id: 'sample-message' }
const attachment = { id: 2, filename: 'sample.txt' }
const t = (key: string) => key
beforeEach(() => {
  vi.resetAllMocks()
  mocks.invoke.mockResolvedValue(undefined)
  mocks.save.mockResolvedValue('/tmp/sample.txt')
  mocks.accounts.mockResolvedValue({ data: { accounts: [{ id: 7, auth_type: 'oauth2', email: 'sample@example.invalid' }] } })
  mocks.oauth.mockImplementation(async (_id, callback) => callback({ imap_host: 'imap.example.invalid', imap_port: 993, access_token: 'synthetic-token' }))
})
it('keeps browser attachment restrictions without opening native dialogs', async () => {
  await downloadEmailAttachment(email, attachment, t)
  expect(mocks.message).toHaveBeenCalledWith('emailDetail.desktopDownloadOnly', 'warning')
  expect(mocks.save).not.toHaveBeenCalled()
  expect(mocks.accounts).not.toHaveBeenCalled()
})
it('keeps OAuth attachment download arguments after the feature loads', async () => {
  mocks.desktop.mockReturnValue(true)
  await downloadEmailAttachment(email, attachment, t)
  expect(mocks.oauth).toHaveBeenCalledWith(7, expect.any(Function))
  expect(mocks.invoke).toHaveBeenCalledWith('download_attachment', expect.objectContaining({
    messageId: 'sample-message', filename: 'sample.txt', authType: 'oauth2', accessToken: 'synthetic-token', savePath: '/tmp/sample.txt',
  }))
})
it('does not request mailbox credentials when the save dialog is cancelled', async () => {
  mocks.desktop.mockReturnValue(true); mocks.save.mockResolvedValue(null)
  await downloadEmailAttachment(email, attachment, t)
  expect(mocks.accounts).not.toHaveBeenCalled()
  expect(mocks.invoke).not.toHaveBeenCalled()
})
