def search_notes(notes, query):
    needle = query.lower()
    return [note for note in notes if needle in note.lower()]
