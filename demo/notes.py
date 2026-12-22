def search_notes(notes, query, limit=10):
    needle = query.lower()
    matches = [note for note in notes if needle in note.lower()]
    return matches[:limit]
