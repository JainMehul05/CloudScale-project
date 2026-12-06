export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="release-brand">
      <span className="release-mark" aria-hidden="true"><i /><i /><i /></span>
      {!compact && <span>CloudScale</span>}
    </span>
  );
}
