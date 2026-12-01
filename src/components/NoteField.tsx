import { useEffect, useRef, useState } from 'react';
import { getNote, setNote, useStore } from '../lib/store';

/** Editable memory note for one kanji. Saves as you type, and when it loses focus or closes. */
export function NoteField({ char, autoFocus, className = 'input' }: { char: string; autoFocus?: boolean; className?: string }) {
  const [text, setText] = useState(() => getNote(char));
  const latest = useRef(text);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    setText(getNote(char));
    latest.current = getNote(char);
    return () => {
      clearTimeout(timer.current);
      setNote(char, latest.current);
    };
  }, [char]);

  const change = (v: string) => {
    setText(v);
    latest.current = v;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(char, v), 800);
  };

  return (
    <textarea
      className={className}
      placeholder="How you remember this one: a story, the parts, a word you know…"
      value={text}
      autoFocus={autoFocus}
      onChange={(e) => change(e.target.value)}
      onBlur={() => setNote(char, latest.current)}
    />
  );
}

/** Shows a kanji's note after writing it; tap to add or edit. */
export function NoteInline({ char }: { char: string }) {
  const { notes } = useStore();
  const [editing, setEditing] = useState(false);
  const note = notes.get(char);
  if (editing) {
    return (
      <div className="knote">
        <NoteField char={char} autoFocus className="input dark" />
        <button className="linkbtn" onClick={() => setEditing(false)}>Done</button>
      </div>
    );
  }
  return (
    <button className={`knote${note ? '' : ' empty'}`} onClick={() => setEditing(true)}>
      {note ? <span className="txt">{note}</span> : '+ Add a note to remember it'}
    </button>
  );
}
