// Google Drive for .meepic files. Files live in a folder called "MeePic" and are tagged app=meepic; this app only lists and opens files carrying that tag.
// The Drive token comes from the shared MeeBuilds server (same arrangement as MeeBI), so there is no extra consent window after the first one.
const FORMS = 'https://meeforms.meeket.in'
const CFG = { apiKey: 'AIzaSyAYeRywXAaFFZSoK5vzqCne5L1n3x6U-E0', authDomain: 'meeket-in.firebaseapp.com', projectId: 'meeket-in', appId: (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined) ?? '1:308875272962:web:54a4f311c8f789cd84d81b' }
export class DriveError extends Error { constructor(msg: string, public code: 'signin' | 'link' | 'offline' | 'api') { super(msg) } }
async function idToken(): Promise<string | null> {
  const [{ initializeApp, getApps }, A] = await Promise.all([import('firebase/app'), import('firebase/auth')]), app = getApps()[0] ?? initializeApp(CFG), auth = A.getAuth(app)
  await auth.authStateReady(); return auth.currentUser ? auth.currentUser.getIdToken() : null
}
let cached: { t: string; exp: number } | null = null
async function token(): Promise<string> {
  if (cached && cached.exp > Date.now() + 60000) return cached.t
  const id = await idToken(); if (!id) throw new DriveError('Sign in to save to Google Drive.', 'signin')
  let r: Response; try { r = await fetch(FORMS + '/api/meegroup/drive-token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ idToken: id }), credentials: 'omit' }) } catch { throw new DriveError("Couldn't reach MeeBuilds. Check your connection.", 'offline') }
  const j = (await r.json().catch(() => ({}))) as { token?: string; expiresIn?: number }
  if (r.ok && j.token) { cached = { t: j.token, exp: Date.now() + Math.min(j.expiresIn ?? 3000, 3000) * 1000 }; return j.token }
  if (r.status === 409 || r.status === 403) throw new DriveError('Google Drive is not linked to your MeeBuilds account yet. Open MeeBI or MeeForms once, sign in and allow Drive.', 'link')
  throw new DriveError(`MeeBuilds could not reach Google Drive (error ${r.status}).`, 'api')
}
const api = async (path: string, init: RequestInit = {}, upload = false) => {
  const r = await fetch((upload ? 'https://www.googleapis.com/upload/drive/v3' : 'https://www.googleapis.com/drive/v3') + path, { ...init, headers: { ...(init.headers ?? {}), authorization: 'Bearer ' + (await token()) } })
  if (r.status === 401) { cached = null }; if (!r.ok) throw new DriveError('Google Drive said: ' + r.status, 'api'); return r
}
const TAG = "appProperties has { key='app' and value='meepic' }"
let folderId: string | null = null
async function folder(): Promise<string> {
  if (folderId) return folderId
  const r = await (await api(`/files?q=${encodeURIComponent(`mimeType='application/vnd.google-apps.folder' and name='MeePic' and trashed=false and ${TAG}`)}&fields=files(id)`)).json()
  if (r.files?.[0]) return (folderId = r.files[0].id)
  const c = await (await api('/files?fields=id', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'MeePic', mimeType: 'application/vnd.google-apps.folder', appProperties: { app: 'meepic' } }) })).json(); return (folderId = c.id)
}
export interface DriveFile { id: string; name: string; modifiedTime: string; size?: string }
export async function listDrive(): Promise<DriveFile[]> { const f = await folder(); const r = await (await api(`/files?q=${encodeURIComponent(`'${f}' in parents and trashed=false and ${TAG} and not appProperties has { key='kind' and value='preview' }`)}&orderBy=modifiedTime desc&pageSize=100&fields=files(id,name,modifiedTime,size)`)).json(); return r.files ?? [] }
export async function saveDrive(name: string, blob: Blob, existing?: string): Promise<string> {
  const meta: Record<string, unknown> = { name, appProperties: { app: 'meepic' } }; if (!existing) meta.parents = [await folder()]
  const b = 'meepic' + Math.random().toString(36).slice(2), body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${blob.type || 'application/octet-stream'}\r\n\r\n`, blob, `\r\n--${b}--`])
  const r = await api(existing ? `/files/${existing}?uploadType=multipart&fields=id` : '/files?uploadType=multipart&fields=id', { method: existing ? 'PATCH' : 'POST', headers: { 'content-type': `multipart/related; boundary=${b}` }, body }, true); return (await r.json()).id
}
export const readDrive = async (id: string) => (await api(`/files/${id}?alt=media`)).blob()
export const deleteDrive = async (id: string) => { await api(`/files/${id}`, { method: 'DELETE' }) }

/** A PNG picture of the project, kept next to it in Drive (tagged kind=preview, src=<project id>) so MeeSlide, MeeDoc and the other
 *  MeeBuilds Applications can insert it and send "Edit" back here. It is replaced on every save, so inserted copies can be refreshed. */
export async function savePreview(src: string, name: string, png: Blob): Promise<void> {
  const q = encodeURIComponent(`appProperties has { key='app' and value='meepic' } and appProperties has { key='kind' and value='preview' } and appProperties has { key='src' and value='${src.replace(/[^\w-]/g, '')}' } and trashed=false`)
  const old = (await (await api(`/files?q=${q}&fields=files(id)`)).json()).files?.[0]?.id as string | undefined
  const meta: Record<string, unknown> = { name, appProperties: { app: 'meepic', kind: 'preview', src } }; if (!old) meta.parents = [await folder()]
  const b = 'meepic' + Math.random().toString(36).slice(2), body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: image/png\r\n\r\n`, png, `\r\n--${b}--`])
  await api(old ? `/files/${old}?uploadType=multipart&fields=id` : '/files?uploadType=multipart&fields=id', { method: old ? 'PATCH' : 'POST', headers: { 'content-type': `multipart/related; boundary=${b}` }, body }, true)
}
