export type ShareLink = { ok: true; url: string; token: string } | { ok: false }

export async function createShareLink(noteId: string): Promise<ShareLink> {
  const response = await fetch(`/api/notes/${noteId}/share`, { method: "POST" })
  if (!response.ok) return { ok: false }
  return { ok: true, ...(await response.json()) }
}
