// The sidebar's small inline forms.
import { useState, type FormEvent, type ReactNode } from "react";

function InlineForm(props: {
  submitLabel: string;
  onSubmit: () => void;
  onCancel: () => void;
  canSubmit?: boolean;
  children: ReactNode;
}) {
  function submit(event: FormEvent) {
    event.preventDefault();
    props.onSubmit();
  }
  return (
    <form
      className="inline-form"
      onSubmit={submit}
      onKeyDown={(e) => e.key === "Escape" && props.onCancel()}
    >
      {props.children}
      <button type="submit" disabled={props.canSubmit === false}>
        {props.submitLabel}
      </button>
      <button type="button" onClick={props.onCancel}>
        Cancel
      </button>
    </form>
  );
}

export function NameForm(props: {
  submitLabel: string;
  initial?: string;
  placeholder?: string;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(props.initial ?? "");
  return (
    <InlineForm submitLabel={props.submitLabel} onSubmit={() => props.onSubmit(name)} onCancel={props.onCancel}>
      <input
        aria-label="Name"
        autoFocus
        placeholder={props.placeholder}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onFocus={(e) => e.target.select()}
      />
    </InlineForm>
  );
}

/** Picks a folder; "" is the drawings folder itself. */
export function MoveForm(props: {
  destinations: string[];
  onSubmit: (folder: string) => void;
  onCancel: () => void;
}) {
  const [chosen, setChosen] = useState(props.destinations[0]);
  const none = chosen === undefined;
  return (
    <InlineForm
      submitLabel="Move"
      canSubmit={!none}
      onSubmit={() => props.onSubmit(chosen)}
      onCancel={props.onCancel}
    >
      {none ? (
        <span>There's no other folder to move it to.</span>
      ) : (
        <select aria-label="Move to" autoFocus value={chosen} onChange={(e) => setChosen(e.target.value)}>
          {props.destinations.map((folder) => (
            <option key={folder} value={folder}>
              {folder || "Drawings folder"}
            </option>
          ))}
        </select>
      )}
    </InlineForm>
  );
}

/** A button that asks again before doing something that can't be undone. */
export function ConfirmButton(props: { label: string; confirmLabel: string; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button onClick={() => setAsking(true)}>{props.label}</button>;
  return (
    <>
      <button
        className="danger"
        onClick={() => {
          setAsking(false);
          props.onConfirm();
        }}
      >
        {props.confirmLabel}
      </button>
      <button autoFocus onClick={() => setAsking(false)}>
        Cancel
      </button>
    </>
  );
}
