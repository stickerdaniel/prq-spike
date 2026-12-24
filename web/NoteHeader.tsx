import { useState } from "react"
import { Button } from "./components/Button"
import { createShareLink } from "./shareLink"

type Props = { note: { id: string; title: string }; onEdit: () => void }

export function NoteHeader({ note, onEdit }: Props) {
  const [message, setMessage] = useState("")

  async function share() {
    const link = await createShareLink(note.id)
    console.log("share link", link)
    if (!link.ok) return setMessage("Something went wrong.")
    await navigator.clipboard.writeText(link.url)
    setMessage("Link copied.")
  }

  return (
    <header>
      <h2>{note.title}</h2>
      <Button onClick={onEdit}>Edit</Button>
      <button style={{ background: "#2370cd", color: "white" }} onClick={share}>
        Share
      </button>
      <p role="status">{message}</p>
    </header>
  )
}
