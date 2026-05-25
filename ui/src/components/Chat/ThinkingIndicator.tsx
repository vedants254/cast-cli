/** Pulsing dots shown while the agent is processing. */
export default function ThinkingIndicator() {
  return (
    <div className="pt-2">
      <span
        style={{
          fontWeight: 700,
          fontSize: '0.72rem',
          color: 'var(--muted-text)',
          textTransform: 'uppercase',
          letterSpacing: '0.04em',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
        }}
      >
        Thinking
        <span style={{ display: 'inline-flex', gap: '3px' }}>
          {[0, 0.2, 0.4].map((delay, i) => (
            <span
              key={i}
              style={{
                width: 4,
                height: 4,
                borderRadius: '50%',
                backgroundColor: 'var(--accent)',
                display: 'inline-block',
                animation: `dotPulse 1.4s ease-in-out ${delay}s infinite`,
              }}
            />
          ))}
        </span>
      </span>
    </div>
  );
}
