export function PageIntro({ id, title, description, children }) {
  return (
    <div className="page-intro">
      <div>
        <h1 id={id}>{title}</h1>
        <p>{description}</p>
      </div>
      {children}
    </div>
  );
}

export function Feedback({ id, status }) {
  return (
    <p id={id} className={`feedback ${status?.tone ?? "neutral"}`} role="status" hidden={!status}>
      {status?.text}
    </p>
  );
}
