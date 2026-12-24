import { useState } from "react"
import { Button } from "./components/Button"
import { createShareLink } from "./shareLink"

type Props = { note: { id: string; title: string }; onEdit: () => void }

export function NoteHeader({ note, onEdit }: Props) {
  const [message, setMessage] = useState("")

  async function share() {
    const link = await createShareLink(note.id)
    if (!link.ok) return setMessage("The link couldn't be created. Check your connection and press Share again.")
    await navigator.clipboard.writeText(link.url)
    setMessage("Link copied.")
  }

  return (
    <header>
      <h2>{note.title}</h2>
      <Button onClick={onEdit}>Edit</Button>
      <Button onClick={share}>Share</Button>
      <p role="status">{message}</p>
    </header>
  )
}
