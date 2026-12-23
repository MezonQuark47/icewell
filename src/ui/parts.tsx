import { useEffect, useState, type PropsWithChildren, type ReactNode } from 'react';

export function Panel({ title, close, children }: PropsWithChildren<{ title: ReactNode; close: () => void }>) {
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) close();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [close]);
  return (
    <aside className="panel">
      <div className="slab">
        <button type="button" className="shut" onClick={close} aria-label="Close">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" /></svg>
        </button>
        <h2>{title}</h2>
        {children}
      </div>
    </aside>
  );
}

/** One choice out of a few, as a row of buttons. */
export function Choice<T extends string>({ name, label, value, options, onChange }: {
  name: string;
  label: ReactNode;
  value: T;
  options: { value: T; text: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div>
        {options.map((option) => (
          <label key={option.value}>
            <input type="radio" name={name} checked={value === option.value} onChange={() => onChange(option.value)} />
            <span>{option.text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The time, a few times a second only while something on the page counts down. */
export function useNow(every = 1000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}
