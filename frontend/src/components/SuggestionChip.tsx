export function SuggestionChip({
  text,
  onPick,
  disabled = false,
}: {
  text: string;
  onPick: (text: string) => void;
  disabled?: boolean;
}) {
  return (
    <button type="button" className="suggestion-chip" onClick={() => onPick(text)} disabled={disabled}>
      {text}
    </button>
  );
}
