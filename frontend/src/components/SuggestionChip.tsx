export function SuggestionChip({ text, onPick }: { text: string; onPick: (text: string) => void }) {
  return (
    <button type="button" className="suggestion-chip" onClick={() => onPick(text)}>
      {text}
    </button>
  );
}
