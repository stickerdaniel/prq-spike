import { Button } from "./components/Button"

type Props = { note: { id: string; title: string }; onEdit: () => void }

export function NoteHeader({ note, onEdit }: Props) {
  return (
    <header>
      <h2>{note.title}</h2>
      <Button onClick={onEdit}>Edit</Button>
    </header>
  )
}
